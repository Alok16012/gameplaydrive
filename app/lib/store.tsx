"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Txn, TxnType } from "./data";
import { errText, supabase } from "./supabase";

// Player wallet: one virtual-coin balance stored in Supabase (public.wallets), with every change in public.ledger.
// Games need a synchronous answer to "can I place this bet?", so debits are checked and applied locally first
// (ref mirror, PRD WAL-3 "lock, then validate") and then confirmed by the database; if the database refuses,
// the balance is reloaded from the server.

export interface Player { id: string; code: string; name: string; first: string; phone: string; agent: string | null }

interface Store {
  total: number;
  /** The player's last 300 ledger lines — read them through useLedger(), which keeps them loaded while on screen. */
  ledger: Txn[];
  /** Keep the ledger loaded and fresh while the caller is mounted (returns the cleanup). */
  watchLedger: () => () => void;
  hidden: boolean;
  toggleHidden: () => void;
  /** `seats`: players at the table (Ludo 2 or 4) — the server sets the prize cap and the win share from it. */
  debit: (amount: number, game: string, seats?: number) => boolean;
  credit: (amount: number, game: string, label?: string) => void;
  limits: { deposit: number; loss: number; session: number };
  setLimits: (l: { deposit: number; loss: number; session: number }) => void;
  toast: string | null;
  showToast: (msg: string) => void;
  player: Player | null;
  signIn: (p: Player) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Take a balance computed by the game server (and reload history shortly after). */
  applyBalance: (coins: number) => void;
  /**
   * The server settles a round at once, so its balance already holds winnings the table hasn't shown yet (the
   * ball is still rolling, the cards are still being dealt). Hold that amount back from the balance on screen —
   * including any reload from the server in the meantime — and call the returned function when the result is
   * shown. It releases by itself after `maxMs` in case the screen is left mid-round.
   */
  holdWinnings: (amount: number, maxMs?: number) => () => void;
}

const Ctx = createContext<Store | null>(null);

export interface LedgerRow { id: number; amount: number; kind: string; note: string | null; created_at: string }

const KIND: Record<string, { type: TxnType; title: string }> = {
  mint: { type: "deposit", title: "Coins received" },
  transfer_in: { type: "deposit", title: "Coins received" },
  burn: { type: "withdraw", title: "Coins removed" },
  transfer_out: { type: "withdraw", title: "Coins taken back" },
  bet: { type: "bet", title: "Bet placed" },
  win: { type: "winning", title: "Winnings" },
  refund: { type: "bonus", title: "Refund" },
};

// One formatter for every row: building one per row (toLocaleString with options) is slow on cheap phones.
const WHEN = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const toTxn = (r: LedgerRow): Txn => ({
  id: String(r.id),
  type: KIND[r.kind]?.type ?? "bet",
  title: KIND[r.kind]?.title ?? r.kind,
  sub: `${r.note ?? ""} • ${WHEN.format(new Date(r.created_at))}`,
  amount: r.amount,
  status: "Success",
  at: r.created_at,
});

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [total, setTotal] = useState(0);
  const balRef = useRef(0);
  const setBal = useCallback((n: number) => { balRef.current = n; setTotal(n); }, []);
  const [txns, setTxns] = useState<Txn[]>([]);
  const [hidden, setHidden] = useState(false);
  const [limits, setLimits] = useState({ deposit: 10000, loss: 5000, session: 120 });
  const [toast, setToast] = useState<string | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const refreshTimer = useRef<number | null>(null);
  const held = useRef(0); // winnings the server has paid but the game hasn't revealed yet

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2200);
  }, []);

  // The ledger (300 rows) is only shown on the wallet / history / profile screens. Every bet, win, focus and
  // wallet event used to reload and re-format all of it and re-render the whole app; now it is loaded only while one
  // of those screens is open (useLedger), and everything else reloads just the balance.
  const ledgerUsers = useRef(0);
  const loadLedger = useCallback(async (uid: string) => {
    const { data: l } = await supabase().from("ledger").select("id, amount, kind, note, created_at").eq("user_id", uid).order("id", { ascending: false }).limit(300); // id: the order they were written, even within one second
    if (l) setTxns((l as LedgerRow[]).map(toTxn));
  }, []);

  const refresh = useCallback(async () => {
    const sb = supabase();
    const { data: s } = await sb.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid) return;
    const [{ data: w }] = await Promise.all([
      sb.from("wallets").select("coins").eq("user_id", uid).maybeSingle(),
      ledgerUsers.current > 0 ? loadLedger(uid) : null,
    ]);
    if (w) setBal(Math.max(0, w.coins - held.current));
  }, [setBal, loadLedger]);

  const watchLedger = useCallback(() => {
    ledgerUsers.current += 1;
    supabase().auth.getSession().then(({ data }) => { const uid = data.session?.user.id; if (uid) loadLedger(uid); });
    return () => { ledgerUsers.current -= 1; };
  }, [loadLedger]);

  // Batch history reloads while a game fires several bets in a row.
  const refreshSoon = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(refresh, 1200);
  }, [refresh]);

  const applyBalance = useCallback((n: number) => {
    const shown = Math.max(0, n - held.current);
    if (shown === balRef.current) return;
    setBal(shown);
    refreshSoon();
  }, [setBal, refreshSoon]);

  const holdWinnings = useCallback((amount: number, maxMs = 20000) => {
    const amt = Math.round(amount);
    if (!(amt > 0)) return () => {};
    held.current += amt;
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      window.clearTimeout(t);
      held.current -= amt;
      setBal(balRef.current + amt);
    };
    const t = window.setTimeout(release, maxMs);
    return release;
  }, [setBal]);

  const signIn = useCallback(async (p: Player) => {
    setPlayer(p);
    await refresh();
  }, [refresh]);

  // Keep wallet balance & ledger synced in real time (e.g. when an admin approves a withdrawal or deposit).
  useEffect(() => {
    const uid = player?.id;
    if (!uid) return;
    const sb = supabase();
    const ch = sb
      .channel(`wallet-sync-${uid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "wallets", filter: `user_id=eq.${uid}` }, (payload) => {
        // The event carries the new balance: show it at once, and reload (debounced) only for the ledger.
        const coins = (payload.new as { coins?: unknown } | null)?.coins;
        if (typeof coins === "number") {
          setBal(Math.max(0, coins - held.current));
          if (ledgerUsers.current > 0) refreshSoon();
        } else refreshSoon();
      })
      .subscribe();
    const onFocus = () => { if (!document.hidden) refresh(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      sb.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [player?.id, refresh, refreshSoon, setBal]);

  const signOut = useCallback(async () => {
    // This device only. The default (global) also revokes every other device's session — so when an old phone was
    // signed out for "opened on another device", the new phone was thrown out too once its token came up for renewal.
    await supabase().auth.signOut({ scope: "local" });
    setPlayer(null);
    setBal(0);
    setTxns([]);
  }, [setBal]);

  const debit = useCallback(
    (amount: number, game: string, seats?: number) => {
      const amt = Math.round(amount);
      if (amt <= 0) return true;
      if (balRef.current < amt) return false;
      setBal(balRef.current - amt);
      const bet = (withSeats: boolean) => supabase().rpc("game_bet", { amount: amt, p_note: game, ...(withSeats ? { p_seats: seats } : {}) });
      (async () => {
        let { data, error } = await bet(seats !== undefined);
        // A database from before migration 125 has no p_seats: place the bet the old way.
        if (error?.code === "PGRST202" && seats !== undefined) ({ data, error } = await bet(false));
        if (error) {
          showToast(errText(error));
          refresh();
        } else if (typeof data === "number") refreshSoon();
      })();
      return true;
    },
    [setBal, showToast, refresh, refreshSoon],
  );

  const credit = useCallback(
    (amount: number, game: string, label = "Game Winnings") => {
      const amt = Math.round(amount);
      if (amt <= 0) return;
      setBal(balRef.current + amt);
      const kind = /refund/i.test(label) ? "refund" : "win";
      supabase().rpc("game_payout", { amount: amt, p_note: game, p_kind: kind }).then(({ error }) => {
        if (error) {
          showToast(errText(error));
          refresh();
        } else refreshSoon();
      });
    },
    [setBal, showToast, refresh, refreshSoon],
  );

  const value = useMemo<Store>(
    () => ({
      total, ledger: txns, watchLedger, hidden,
      toggleHidden: () => setHidden((h) => !h),
      debit, credit, limits, setLimits, toast, showToast, player, signIn, signOut, refresh, applyBalance, holdWinnings,
    }),
    [total, txns, watchLedger, hidden, debit, credit, limits, toast, showToast, player, signIn, signOut, refresh, applyBalance, holdWinnings],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}

/** The player's ledger (last 300 lines), kept loaded and fresh while the calling screen is open. */
export function useLedger(): Txn[] {
  const { ledger, watchLedger } = useStore();
  useEffect(() => watchLedger(), [watchLedger]);
  return ledger;
}

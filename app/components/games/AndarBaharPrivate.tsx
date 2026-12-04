"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, History, Share2, Users } from "lucide-react";
import { sfx } from "../../lib/sound";
import { inr, type Card } from "../../lib/data";
import { useStore } from "../../lib/store";
import { errText, fire, supabase } from "../../lib/supabase";
import { clearActive } from "../../lib/rejoin";
import { Chip, Header, Money } from "../ui";
import type { Nav } from "../nav";
import { AndarBaharTable, CHIPS, type Round } from "./Casino";

// Andar Bahar at a private table (migration 131): up to 6 players sit at a table opened with an invite code and bet
// against the dealer on the same cards. The table runs in the database — this screen shows what ab_state returns
// (asked once a second), sends bets with ab_bet, and plays the deal the server has already decided and settled.

type Side = "andar" | "bahar";
interface Seat { seat: number; name: string; me: boolean; andar: number; bahar: number; payout: number }
interface View {
  id: string; code: string; host: boolean; round: number; phase: "waiting" | "betting" | "dealing" | "result"; version: number;
  ends_at: string | null; server_now: string; deal_ms: number | null;
  cards: { joker: Card; andar: Card[]; bahar: Card[] } | null; winner: Side | null; hist: Side[];
  fee: number; min_bet: number; max_bet: number; balance: number; seats: Seat[]; refused?: string;
}

const SEATS = 6;
const COLOR: Record<Side, string> = { andar: "#2563eb", bahar: "#e11d48" };
const LABEL: Record<Side, string> = { andar: "Andar", bahar: "Bahar" };
const BET_MS = 15000;

export function AndarBaharPrivate({ nav, code }: { nav: Nav; code: string }) {
  const { total, showToast, applyBalance, holdWinnings } = useStore();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [chip, setChip] = useState(100);
  const [queued, setQueued] = useState<Record<Side, number>>({ andar: 0, bahar: 0 }); // tapped, not yet answered
  const offset = useRef(0); // server clock − this phone's clock
  const tableId = useRef<string | null>(null);
  const version = useRef(-1);
  const release = useRef<{ round: number; fn: () => void } | null>(null); // my winnings, held until the cards are out
  const told = useRef(0); // the round whose result has been announced

  const take = useCallback((view: View) => {
    if (view.id === tableId.current && view.version < version.current) return; // a slow reply, overtaken by a newer one
    tableId.current = view.id;
    version.current = view.version;
    offset.current = new Date(view.server_now).getTime() - Date.now();
    // The server pays a win the moment it deals; keep it off the balance until the deal has been shown.
    const mine = view.seats.find((s) => s.me);
    if (view.phase === "dealing" && mine && mine.payout > 0 && release.current?.round !== view.round) {
      release.current = { round: view.round, fn: holdWinnings(mine.payout, (view.deal_ms ?? 8000) + 4000) };
    }
    if (view.phase !== "dealing" && release.current) { release.current.fn(); release.current = null; }
    setErr("");
    setV(view);
    applyBalance(view.balance);
  }, [applyBalance, holdWinnings]);

  // Sit down (the code is the table), then follow it: one request at a time, none while the tab is hidden.
  useEffect(() => {
    let stop = false;
    let t: number | undefined;
    let lastJoin = 0;
    const join = async () => {
      lastJoin = Date.now();
      const { data, error } = await supabase().rpc("ab_join", { p_code: code });
      if (stop) return;
      if (error) { setV(null); tableId.current = null; return setErr(errText(error)); }
      version.current = -1;
      take(data as View);
    };
    const loop = async () => {
      if (!document.hidden && tableId.current) {
        const { data, error } = await supabase().rpc("ab_state", { p_table: tableId.current });
        if (stop) return;
        if (!error) take(data as View);
        // Away too long and the table gave the seat up: sit down again (not more than once in 20 s).
        else if (/not at this table/i.test(error.message) && Date.now() - lastJoin > 20000) await join();
        else if (!/abort|fetch/i.test(error.message)) setErr(errText(error));
      }
      if (!stop) t = window.setTimeout(loop, 1000);
    };
    join().then(loop);
    const clock = window.setInterval(() => setNow(Date.now()), 250);
    return () => { stop = true; window.clearTimeout(t); window.clearInterval(clock); release.current?.fn(); release.current = null; };
  }, [code, take]);

  // Bets go out one after another, in the order tapped; the chip shows on the table at once.
  const betQueue = useRef<{ side: Side; amount: number }[]>([]);
  const sending = useRef(false);
  const flush = async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      while (betQueue.current.length && tableId.current) {
        const b = betQueue.current.shift()!;
        const { data, error } = await supabase().rpc("ab_bet", { p_table: tableId.current, p_side: b.side, p_amount: b.amount });
        setQueued((q) => ({ ...q, [b.side]: Math.max(0, q[b.side] - b.amount) }));
        const refused = error ? errText(error) : (data as View).refused;
        if (!error) take(data as View);
        if (refused) {
          showToast(refused);
          betQueue.current = [];
          setQueued({ andar: 0, bahar: 0 });
          break;
        }
      }
    } finally {
      sending.current = false;
    }
  };

  const serverNow = now + offset.current;
  const endsAt = v?.ends_at ? new Date(v.ends_at).getTime() : 0;
  const left = Math.max(0, endsAt - serverNow);
  const secs = Math.ceil(left / 1000);
  const me = v?.seats.find((s) => s.me) ?? null;
  const betting = v?.phase === "betting" && left > 400;
  const mineOn = (s: Side) => (me?.[s] ?? 0) + queued[s];
  const pool = (s: Side) => (v?.seats ?? []).reduce((a, x) => a + x[s], 0) + queued[s];
  const pays = 2 - (v?.fee ?? 10) / 100; // what 1 coin on the winning side returns

  const place = (side: Side) => {
    if (!v || !betting) return;
    if (chip < v.min_bet) return showToast(`Minimum bet here is ${inr(v.min_bet)}`);
    if (mineOn(side) + chip > v.max_bet) return showToast(`Maximum ${inr(v.max_bet)} on one side`);
    if (total - queued.andar - queued.bahar < chip) return showToast("Not enough coins — ask your agent");
    sfx.chip();
    setQueued((q) => ({ ...q, [side]: q[side] + chip }));
    betQueue.current.push({ side, amount: chip });
    flush();
  };

  // The cards as the single-player table shows them; one object per round, so a poll doesn't restart the deal.
  const round = useMemo<Round | null>(
    () => (v?.cards && v.winner ? { cards: v.cards as unknown as Round["cards"], winner: v.winner } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v?.round, !!v?.cards],
  );
  const shownPhase = v?.phase === "result" ? "result" : v?.phase === "dealing" ? "dealing" : "betting";

  // Result: once per round, with its sound.
  useEffect(() => {
    if (!v || v.phase !== "result" || told.current === v.round) return;
    told.current = v.round;
    const mine = v.seats.find((s) => s.me);
    if (!mine || mine.andar + mine.bahar === 0) return;
    if (mine.payout > 0) sfx.win(); else sfx.lose();
  }, [v]);

  const leave = () => {
    if (tableId.current) fire(supabase().rpc("ab_leave", { p_table: tableId.current }));
    clearActive();
    nav.back();
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); showToast("Table code copied"); } catch { showToast(`Table code: ${code}`); }
  };
  const share = async () => {
    const text = `Join my Andar Bahar table on Khelobaazi — code ${code}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); showToast("Invite copied"); }
    } catch { /* closed the share sheet */ }
  };

  if (!v) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center fadein">
        <div className="text-sm text-white/80">{err || "Finding the table…"}</div>
        {err && <button onClick={nav.back} className="btn-ghost pill px-6 py-2.5 text-sm">Back</button>}
      </div>
    );
  }

  const won = v.phase === "result" && me ? me.payout : 0;
  const staked = me ? me.andar + me.bahar : 0;
  const seatAt = (i: number) => v.seats.find((s) => s.seat === i) ?? null;

  return (
    <div className="pb-6 fadein min-h-dvh flex flex-col">
      <Header
        title="Andar Bahar"
        sub={`Private table • Round #${v.round}`}
        onBack={leave}
        right={
          <div className="text-right">
            <div className="text-[10px] text-white/50">Balance</div>
            <Money n={Math.max(0, total - queued.andar - queued.bahar)} className="text-sm font-semibold text-neon-400" />
          </div>
        }
      />

      <div className="px-4">
        {/* Invite code */}
        <div className="card px-3 py-2 flex items-center gap-2">
          <div className="text-[11px] text-white/50">Table code</div>
          <div className="font-bold tracking-[0.25em] text-gold-300">{v.code}</div>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={copy} className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs flex items-center gap-1"><Copy size={13} /> Copy</button>
            <button onClick={share} className="btn-green rounded-lg px-2.5 py-1.5 text-xs flex items-center gap-1"><Share2 size={13} /> Invite</button>
          </div>
        </div>

        {/* Last winners */}
        <div className="flex items-center gap-2 mt-3">
          <History size={14} className="text-white/40 shrink-0" />
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
            {v.hist.map((w, i) => (
              <span key={v.round - i} className={`w-5 h-5 rounded-full grid place-items-center text-[9px] font-bold shrink-0 ${i === 0 ? "ring-2 ring-white/70" : ""}`} style={{ background: COLOR[w] }}>
                {w === "andar" ? "A" : "B"}
              </span>
            ))}
            {v.hist.length === 0 && <span className="text-[11px] text-white/30">First round</span>}
          </div>
          <div className="ml-auto text-[11px] text-white/50 flex items-center gap-1 shrink-0"><Users size={13} />{v.seats.length}/{SEATS}</div>
        </div>

        {/* Table: the dealer's cards */}
        <div className="mt-4 mx-1 rounded-3xl felt p-4 relative overflow-hidden" style={{ minHeight: 190 }}>
          <div className="absolute top-3 left-1/2 -translate-x-1/2 text-[10px] tracking-[0.3em] text-white/40 uppercase">Dealer</div>
          <div className="flex items-center justify-center pt-6" style={{ minHeight: 140 }}>
            <AndarBaharTable round={round} phase={shownPhase} />
          </div>
          {v.phase === "result" && v.winner && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center pop">
              <div className="pill px-4 py-1.5 text-sm font-semibold" style={{ background: COLOR[v.winner] }}>{LABEL[v.winner]} wins!</div>
            </div>
          )}
        </div>

        {/* Seats */}
        <div className="grid grid-cols-3 gap-2 mt-4">
          {Array.from({ length: SEATS }, (_, i) => {
            const s = seatAt(i);
            if (!s) {
              return (
                <button key={i} onClick={share} className="rounded-2xl border border-dashed border-white/15 py-2.5 text-center text-[11px] text-white/35 active:scale-95">
                  <div className="w-8 h-8 mx-auto rounded-full bg-white/5 grid place-items-center text-base">+</div>
                  <div className="mt-1">Invite</div>
                </button>
              );
            }
            const wonSeat = v.phase === "result" && s.payout > 0;
            return (
              <div key={i} className={`rounded-2xl py-2 px-1.5 text-center border ${s.me ? "border-neon-400/50 bg-neon-400/5" : "border-white/10 bg-white/[.03]"} ${wonSeat ? "shadow-[0_0_14px_rgba(253,224,71,.35)] border-gold-300" : ""}`}>
                <div className="w-8 h-8 mx-auto rounded-full grid place-items-center text-sm font-bold text-slate-900" style={{ background: "linear-gradient(135deg,#fde68a,#f59e0b)" }}>
                  {s.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="mt-1 text-[11px] font-medium truncate">{s.me ? "You" : s.name}</div>
                <div className="mt-1 flex justify-center gap-1 min-h-[16px]">
                  {(["andar", "bahar"] as Side[]).map((side) => {
                    const amt = s[side] + (s.me ? queued[side] : 0);
                    return amt > 0 ? <span key={side} className="pill px-1.5 text-[9px] font-bold leading-4 whitespace-nowrap" style={{ background: COLOR[side] }}>{side === "andar" ? "A" : "B"} {amt.toLocaleString("en-IN")}</span> : null;
                  })}
                </div>
                {wonSeat && <div className="text-[10px] font-semibold text-gold-300 mt-0.5 pop">+{inr(s.payout)}</div>}
              </div>
            );
          })}
        </div>

        {/* Clock */}
        <div className="mt-4 flex items-center gap-3">
          <div className={`w-12 h-12 rounded-full grid place-items-center font-bold text-lg shrink-0 ${v.phase === "betting" ? (secs <= 5 ? "bg-rose-500/20 text-rose-400" : "bg-neon-400/15 text-neon-400") : "bg-white/10 text-white/60"}`}>
            {v.phase === "betting" ? secs : "—"}
          </div>
          <div className="flex-1">
            <div className="text-sm font-medium">
              {v.phase === "betting" ? "Place your bets" : v.phase === "dealing" ? "Bets closed • Dealing…" : v.phase === "result" ? "Round complete" : "Waiting for players"}
            </div>
            <div className="h-1.5 rounded-full bg-white/10 mt-1.5 overflow-hidden">
              <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${v.phase === "betting" ? Math.min(100, (left / BET_MS) * 100) : 0}%`, background: secs <= 5 ? "#f43f5e" : "#4ade80" }} />
            </div>
          </div>
        </div>

        {/* Bet on a side */}
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          {(["andar", "bahar"] as Side[]).map((side) => {
            const my = mineOn(side);
            const winner = v.phase === "result" && v.winner === side;
            return (
              <button
                key={side}
                onClick={() => place(side)}
                disabled={!betting}
                data-sfx="off"
                className={`relative rounded-2xl p-3 text-center border-2 transition-all active:scale-95 disabled:opacity-60 ${winner ? "scale-105 !opacity-100" : ""}`}
                style={{ background: `linear-gradient(180deg, ${COLOR[side]}55, ${COLOR[side]}22)`, borderColor: winner ? "#fde68a" : `${COLOR[side]}88`, boxShadow: winner ? `0 0 24px ${COLOR[side]}` : undefined }}
              >
                <div className="font-semibold">{LABEL[side]}</div>
                <div className="text-[11px] text-white/70">Pays ×{pays.toFixed(2).replace(/0$/, "")}</div>
                <div className="text-[10px] text-white/45 mt-1">Table {inr(pool(side))}</div>
                {my > 0 && (
                  <div className="absolute -top-2.5 -right-2 pop">
                    <span className="pill px-2 py-0.5 text-[11px] font-bold bg-gold-400 text-slate-900 shadow">{inr(my)}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Chips */}
        <div className="flex justify-between items-center mt-5 px-1">
          {CHIPS.map((c) => (
            <Chip key={c.v} value={c.v >= 1000 ? "1K" : c.v} color={c.c} size={50} active={chip === c.v} onClick={() => setChip(c.v)} />
          ))}
        </div>

        <div className="mt-4 text-center text-sm min-h-6">
          {v.phase === "betting" && staked + queued.andar + queued.bahar > 0 && <span className="text-white/70">Your bet: <b className="text-white">{inr(staked + queued.andar + queued.bahar)}</b></span>}
          {v.phase === "result" && staked > 0 && (
            <span className={`pop inline-block font-semibold ${won > 0 ? "text-neon-400" : "text-rose-400"}`}>{won > 0 ? `🎉 You won ${inr(won)}!` : "Better luck next round"}</span>
          )}
        </div>
        <div className="mt-2 text-[11px] text-white/40 text-center leading-relaxed">
          Tap a side to place the selected chip — a bet can&apos;t be taken back once placed. The dealer deals for the whole table;
          a win pays your stake plus the winnings less {v.fee}% commission. Min {inr(v.min_bet)} • Max {inr(v.max_bet)} a side.
        </div>
        {err && <div className="mt-2 text-[11px] text-rose-300 text-center">{err}</div>}
      </div>
    </div>
  );
}

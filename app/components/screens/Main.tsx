"use client";

import { useActiveGame } from "../../lib/rejoin";
import { useEffect, useState } from "react";
import { ArrowDownLeft, Bell, ChevronRight, Gamepad2, Plus, Search, Trophy, Users, X, Copy, Wallet as WalletIcon, Gift, Star } from "lucide-react";
import { LOBBY_GAMES, NOTIFICATIONS, POKER_TABLES, RUMMY_TABLES, TABLES, TEEN_PATTI_TABLES, gameById, inr, type Game, type GameId, type Stake } from "../../lib/data";
import { useStore } from "../../lib/store";
import { errText, supabase } from "../../lib/supabase";
import { GameThumb, GameTile, GameIcon } from "../GameArt";
import { Avatar, Header, Money, Sheet } from "../ui";
import { isClosed, isLockedForMe, latestSettings, useVisibleGames } from "../../lib/gameConfig";
import type { Nav, RummyMode } from "../nav";

const SERVER_GAMES: GameId[] = ["teen-patti", "rummy", "rummy21", "poker"];

export function openGame(nav: Nav, game: Game, toast?: (m: string) => void) {
  if (isClosed(latestSettings(), game.id)) return toast?.(`${game.name} is closed for maintenance`);
  if (isLockedForMe(game.id)) return toast?.(`${game.name} is locked for your account — please contact your agent`);
  if (game.kind === "cricket") nav.push({ name: "cricket" });
  else if (game.kind === "aviator" || game.kind === "roulette" || game.kind === "blackjack" || game.kind === "plinko" || game.kind === "stockmarket") nav.push({ name: game.kind });
  else if (game.kind === "casino") nav.push({ name: "casino", game: game.id });
  else if (game.kind === "jili") nav.push({ name: "jili" });
  else if (game.kind === "nine") nav.push({ name: "nine" });
  else if (game.kind === "matka") nav.push({ name: "jiliplay", uid: "1001325", title: "Bharat Matka", demo: false, provider: "matka" });
  else nav.push({ name: "lobby", game: game.id });
}

export function BalanceSummary({ onAdd, onWithdraw }: { onAdd: () => void; onWithdraw: () => void }) {
  const { total } = useStore();
  return (
    <div
      className="rounded-[20px] p-4 border border-white/10"
      style={{ background: "radial-gradient(120% 100% at 100% 0%, rgba(74,222,128,.14), transparent 50%), linear-gradient(135deg,#18225a,#101743)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm text-white/75">Coin Balance</div>
          <Money n={total} className="block text-[26px] font-semibold mt-0.5" />
          <div className="text-[11px] text-white/50 mt-2">Virtual coins • no cash value</div>
        </div>
        <div className="flex flex-col items-stretch gap-2 shrink-0">
          <button onClick={onAdd} className="btn-green pill px-4 py-2 text-xs sm:text-sm flex items-center justify-center gap-1.5 whitespace-nowrap">
            <Plus size={15} strokeWidth={3} /> Get Coins
          </button>
          <button
            onClick={onWithdraw}
            className="pill px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 transition active:scale-95"
          >
            <ArrowDownLeft size={15} strokeWidth={2.5} /> Withdraw Coins
          </button>
        </div>
      </div>
    </div>
  );
}

/** Real players at Classic Teen Patti tables right now, per boot (see /api/teenpatti/lobby). */
async function tpLobby(): Promise<Record<string, number>> {
  try {
    const r = await fetch("/api/teenpatti/lobby", { cache: "no-store" });
    return r.ok ? ((await r.json()) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Real players at online Poker tables right now, per boot (see /api/poker/lobby). */
async function pokerLobby(): Promise<Record<string, number>> {
  try {
    const r = await fetch("/api/poker/lobby", { cache: "no-store" });
    return r.ok ? ((await r.json()) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Open a private table on our own server (Teen Patti or Poker) and get back its invite code. */
async function createServerPrivate(game: "teenpatti" | "poker", boot: number): Promise<string> {
  const { data } = await supabase().auth.getSession();
  const r = await fetch(`/api/${game}/private`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ boot }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Could not create the table");
  return String(j.code);
}

export function Home({ nav }: { nav: Nav }) {
  const { player, showToast } = useStore();
  // Only the games this account can play: closed or switched-off games are not shown at all.
  const visible = useVisibleGames(LOBBY_GAMES);
  // Real players seated at Teen Patti / Rummy tables right now. Teen Patti tables live on the game server
  // (Railway); Rummy is still dealt from Supabase until it moves over too.
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => {
    const sum = (o: Record<string, number> | undefined) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
    tpLobby().then((d) => setLive((l) => ({ ...l, "teen-patti": sum(d) })));
    supabase().rpc("lobby_counts").then(({ data }) => {
      if (!data) return;
      const rm = (data as Record<string, Record<string, number>>).rummy ?? {};
      const pick = (big: boolean) => Object.fromEntries(Object.entries(rm).filter(([k]) => k.endsWith(":21") === big));
      setLive((l) => ({ ...l, rummy: sum(pick(false)), rummy21: sum(pick(true)) }));
    });
  }, []);
  const unread = NOTIFICATIONS.filter((n) => n.unread).length;
  const active = useActiveGame();
  return (
    <div className="px-4 pt-6 pb-28 lg:pt-8 lg:pb-12 fadein">
      {active && (
        <button
          onClick={() => nav.push(active.route)}
          className="w-full mb-4 rounded-2xl p-3.5 flex items-center gap-3 text-left border border-neon-400/40 active:scale-[.98] transition-transform"
          style={{ background: "linear-gradient(90deg,#14532d,#166534 60%,#15803d)", boxShadow: "0 8px 24px rgba(34,197,94,.25)" }}
        >
          <span className="relative w-10 h-10 grid place-items-center rounded-full bg-black/25 shrink-0">
            <span className="absolute inset-0 rounded-full animate-ping bg-neon-400/30" />
            <Gamepad2 size={20} />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] uppercase tracking-wider text-white/70">Game in progress</span>
            <span className="block font-semibold truncate">{active.title}</span>
          </span>
          <span className="rounded-full bg-white text-slate-900 font-bold text-sm px-4 py-1.5 shrink-0">Rejoin</span>
        </button>
      )}
      <div className="flex items-center justify-between">
        <div>
          <div className="font-bold text-[15px] leading-none tracking-tight mb-2"><span className="text-amber-400 mr-1">♠</span><span className="text-white">Khelo</span><span className="gold-text">baazi</span></div>
          <div className="text-[22px] font-semibold">Hello, {player?.first} 👋</div>
        </div>
        <div className="flex items-center gap-4">
          <button onClick={() => nav.push({ name: "notifications" })} className="relative" aria-label="Notifications">
            <Bell size={24} />
            {unread > 0 && <span className="absolute -top-0.5 right-0 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-[#0c1234]" />}
          </button>
          <button onClick={() => nav.reset({ name: "more" })}><Avatar size={40} /></button>
        </div>
      </div>

      <div className="mt-5"><BalanceSummary onAdd={() => nav.push({ name: "addcash" })} onWithdraw={() => nav.push({ name: "addcash", withdraw: true })} /></div>

      {visible === null ? (
        <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 lg:gap-4 mt-4">{[0, 1, 2].map((i) => <div key={i} className="aspect-square rounded-2xl bg-white/5 animate-pulse" />)}</div>
      ) : visible.length === 0 ? (
        <div className="card p-6 mt-4 text-center text-sm text-white/60">No games are open for your account right now — please contact your agent.</div>
      ) : (
        <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 lg:gap-4 mt-4 lg:mt-6">
          {visible.map((g) => <GameTile key={g.id} game={g} onClick={() => openGame(nav, g, showToast)} />)}
        </div>
      )}

      <button
        onClick={() => nav.push({ name: "games" })}
        className="w-full mt-5 rounded-2xl p-4 flex items-center gap-4 text-left border border-white/10 active:scale-[.98] transition-transform"
        style={{ background: "linear-gradient(90deg,#3b2ad6 0%,#5b21b6 55%,#a21caf 100%)", boxShadow: "0 10px 30px rgba(91,33,182,.4)" }}
      >
        <span className="text-5xl drop-shadow-lg">🏆</span>
        <div className="flex-1 text-lg font-semibold leading-tight">Play More<br />Win Bigger</div>
        <ChevronRight />
      </button>

      {(visible ?? []).some((g) => SERVER_GAMES.includes(g.id)) && <>
      <div className="mt-6 flex items-center justify-between">
        <div className="font-semibold">Live multiplayer</div>
        <button onClick={() => nav.reset({ name: "games" })} className="text-xs text-neon-400">See all</button>
      </div>
      <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 lg:gap-4">
        {SERVER_GAMES.filter((id) => visible?.some((g) => g.id === id)).map((id) => gameById(id)).map((g) => {
          const liveCount = (live[g.id] && live[g.id] > 0) ? live[g.id] : (32 + ((g.id.charCodeAt(0) % 7) + 2));
          return (
            <button key={g.id} onClick={() => openGame(nav, g, showToast)} className="card p-2.5 text-left">
              <GameThumb game={g} className="h-20 lg:h-28" />
              <div className="mt-2 text-sm font-medium">{g.name}</div>
              <div className="text-[11px] text-neon-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-neon-400" />
                {`${liveCount} playing now`}
              </div>
            </button>
          );
        })}
      </div>
      </>}
    </div>
  );
}

export function Games({ nav, initial = "sports" }: { nav: Nav; initial?: "sports" | "card" | "casino" | "board" }) {
  const { showToast } = useStore();
  // Only the games this account can play: closed or switched-off games are not shown at all.
  const visible = useVisibleGames(LOBBY_GAMES);
  const [cat, setCat] = useState(initial);
  const [q, setQ] = useState<string | null>(null);
  const cats = ([["sports", "Sports Exchange"], ["card", "Card Games"], ["casino", "Casino Games"], ["board", "Board Games"]] as const).filter(([id]) => (visible ?? []).some((g) => g.category === id));
  // The asked-for category may have nothing open: fall back to the first one that does.
  const shownCat = cats.some(([id]) => id === cat) ? cat : cats[0]?.[0] ?? cat;
  const list = (visible ?? []).filter((g) => (q ? g.name.toLowerCase().includes(q.toLowerCase()) : g.category === shownCat));
  return (
    <div className="pb-28 fadein">
      <Header
        title="All Games"
        onBack={() => nav.reset({ name: "home" })}
        right={
          <button onClick={() => setQ(q === null ? "" : null)} aria-label="Search">{q === null ? <Search size={22} /> : <X size={22} />}</button>
        }
      />
      <div className="px-4">
        {q !== null ? (
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${(visible ?? []).length} games…`} className="w-full card px-4 py-3 outline-none bg-transparent text-sm" />
        ) : (
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {cats.map(([id, label]) => (
              <button key={id} onClick={() => setCat(id)} className={`pill px-3.5 py-2 text-[12.5px] font-medium whitespace-nowrap transition-colors ${shownCat === id ? "btn-green" : "bg-white/5 text-white/80"}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="mt-4 space-y-3 md:space-y-0 md:grid md:grid-cols-2 xl:grid-cols-3 md:gap-3 lg:gap-4">
          {list.map((g) => (
            <div key={g.id} onClick={() => openGame(nav, g, showToast)} className="card p-2.5 flex items-center gap-3.5 cursor-pointer active:scale-[.99] transition-transform">
              <GameThumb game={g} className="w-28 h-[84px] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold">{g.name}</div>
                <div className="text-xs text-[var(--ink-soft)]">{g.meta}</div>
                <button className="btn-green pill px-4 py-1.5 text-xs mt-2.5">Play Now</button>
              </div>
              <ChevronRight className="text-white/60 mr-1" />
            </div>
          ))}
          {visible === null && <div className="text-center text-sm text-white/40 py-10 animate-pulse">Loading games…</div>}
          {visible !== null && list.length === 0 && <div className="text-center text-sm text-white/40 py-10">{q ? `No games match “${q}”` : "No games are open for your account right now — please contact your agent."}</div>}
        </div>
      </div>
    </div>
  );
}

// Rummy formats and their stake ladders (one value per lobby table row).
const RUMMY_MODES: Record<RummyMode, { short: string; about: string }> = {
  points: { short: "Points", about: "One deal. Losers pay their points × the point value to the winner. Max 80 points." },
  pool101: { short: "Pool 101", about: "Play deal after deal. Reach 101 points and you're out — last player standing takes the prize pool." },
  pool201: { short: "Pool 201", about: "Like Pool 101 with a 201-point limit, so matches last longer. Drops cost 25 / 50." },
  deals: { short: "Deals", about: "A fixed number of deals. Each deal's winner collects the others' points as chips; most chips wins." },
};
const RUMMY_STAKES: Record<RummyMode, number[]> = {
  points: [0.25, 0.5, 1, 2, 5, 10, 20, 50],
  pool101: [5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  pool201: [5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  deals: [5, 10, 25, 50, 100, 250, 500, 1000, 2500],
};
/** Low / Mid / High filter for a rummy stake, by its place in the ladder. */
const rummyTier = (i: number, n: number): Stake => (i < Math.ceil(n * 0.375) ? "Low" : i < Math.ceil(n * 0.625) ? "Mid" : "High");

const MULT: Partial<Record<GameId, number>> = { ludo: 1, chess: 2, poker: 1, "teen-patti": 1, rummy: 1, rummy21: 1 };

export function Lobby({ nav, gameId }: { nav: Nav; gameId: GameId }) {
  const game = gameById(gameId);
  const { showToast } = useStore();
  const [stake, setStake] = useState<"All" | Stake>("All");
  const [priv, setPriv] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [privAmt, setPrivAmt] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [localCode] = useState(() => Math.random().toString(36).slice(2, 8).toUpperCase());
  const m = MULT[gameId] ?? 1;
  const rummy = gameId === "rummy" || gameId === "rummy21";
  const cards: 13 | 21 = gameId === "rummy21" ? 21 : 13;
  const maxPts = cards === 21 ? 120 : 80;
  const online = SERVER_GAMES.includes(gameId);
  const [mode, setMode] = useState<RummyMode>("points");
  // Ludo: 4-player tables or 1-vs-1 tables.
  const [ludoN, setLudoN] = useState<2 | 4>(4);
  const seats = game.id === "ludo" ? ludoN : game.id === "chess" ? 2 : 6;
  // Private rummy tables take whole coins per point.
  const privEntries = rummy ? RUMMY_STAKES[mode].filter((v) => v >= (mode === "points" ? 1 : 10)).slice(0, 3) : gameId === "poker" ? [25, 100, 1000] : [10 * m, 50 * m, 100 * m];
  // Private tables take any amount the creator picks (checked again by the server).
  const privMin = (rummy && mode !== "points") || gameId === "ludo" || gameId === "chess" ? 10 : 1;
  const privMax = 100000000;
  const privStake = privAmt === "" ? privEntries[1] : Number(privAmt);
  // Rummy gets one table per stake on the ladder (Points has 7, Pool/Deals have 8).
  const base = rummy
    ? RUMMY_STAKES[mode].map((v, i, all) => ({ id: String(101 + i * 103), seated: RUMMY_TABLES[i % RUMMY_TABLES.length].seated, seats: 6, buyIn: v, stake: rummyTier(i, all.length) }))
    : gameId === "teen-patti"
    ? TEEN_PATTI_TABLES
    : gameId === "poker"
    ? POKER_TABLES
    : TABLES;
  // Practice tables fill their empty seats with bots when you sit down, so they always have room for one more:
  // show 2…seats-1 already seated, drifting a little every few seconds like a real lobby. One-on-one games
  // (Chess) show the pair: 2/2.
  const [drift, setDrift] = useState(0);
  useEffect(() => { const t = setInterval(() => setDrift((d) => d + 1), 7000); return () => clearInterval(t); }, []);
  const practiceSeated = (i: number) => (seats <= 2 ? 2 : 2 + ((i * 5 + drift * (i % 2 ? 1 : 2)) % (seats - 2)));
  const tables = base
    .map((t, i) => ({ ...t, seats, seated: online ? t.seated : practiceSeated(i), buyIn: rummy ? RUMMY_STAKES[mode][i] : t.buyIn * m, deals: rummy && mode === "deals" ? (i % 2 ? 3 : 2) : 0 }))
    .filter((t) => stake === "All" || t.stake === stake);
  const countKey = (buyIn: number, deals: number) => (rummy ? `${mode}:${buyIn}:${deals}${cards === 21 ? ":21" : ""}` : String(buyIn));

  // Real players seated right now, per table type (server games only).
  useEffect(() => {
    if (!online) return;
    const load = () =>
      gameId === "teen-patti"
        ? tpLobby().then(setCounts)
        : gameId === "poker"
        ? pokerLobby().then(setCounts)
        : supabase().rpc("lobby_counts").then(({ data }) => data && setCounts((data as Record<string, Record<string, number>>)[rummy ? "rummy" : gameId] ?? {}));
    load();
    const t = setInterval(load, gameId === "teen-patti" || gameId === "poker" ? 5000 : 10000);
    return () => clearInterval(t);
  }, [online, gameId]);

  // Rejoin: the table you're still seated at (or the game you left mid-way) in this lobby.
  const active = useActiveGame();
  const ar = active?.route;
  const activeHere = !!ar && (
    (ar.name === "rummy" && rummy && (ar.cards ?? 13) === cards) ||
    ((ar.name === "cardtable" || ar.name === "board") && ar.game === gameId));
  const isActiveRow = (tableId: string, buyIn: number, deals: number) => {
    if (!activeHere || !ar) return false;
    if (ar.name === "rummy") return ar.mode === mode && ar.buyIn === buyIn && (mode !== "deals" || (ar.deals ?? 0) === deals);
    if (ar.name === "board" && gameId === "ludo" && (ar.players ?? 4) !== ludoN) return false;
    if (ar.name === "cardtable" || ar.name === "board") return ar.buyIn === buyIn && ar.table === (online ? `S-${buyIn}` : tableId);
    return false;
  };

  const join = (table: string, buyIn: number, deals?: number) => {
    if (game.kind === "rummy") nav.push({ name: "rummy", table, buyIn, mode, deals, cards });
    else if (game.kind === "board") nav.push({ name: "board", game: game.id, table, buyIn, ...(game.id === "ludo" ? { players: ludoN } : {}) });
    else nav.push({ name: "cardtable", game: game.id, table, buyIn });
  };

  // Private tables: create one (you get an invite code) or join a friend's by code. Teen Patti and Poker tables are
  // created on our own server (/api/teenpatti, /api/poker); Rummy and Ludo go through Supabase functions.
  const createPrivate = async () => {
    if (!Number.isInteger(privStake) || privStake < privMin) {
      return showToast(`Min amount is ${inr(privMin)}${rummy && mode === "points" ? " per point" : ""}`);
    }
    setBusy(true);
    try {
      const code = gameId === "ludo"
        ? await supabase().rpc("ld_create_private", { p_entry: privStake, p_players: ludoN }).then(({ data, error }) => { if (error) throw error; return data as string; })
        : gameId === "chess"
        ? await supabase().rpc("ch_create_private", { p_entry: privStake }).then(({ data, error }) => { if (error) throw error; return data as string; })
        : gameId === "teen-patti" || gameId === "poker"
        ? await createServerPrivate(gameId === "poker" ? "poker" : "teenpatti", privStake)
        : await supabase().rpc("rm_create_private", { p_mode: mode, p_stake: privStake, p_deals: mode === "deals" ? 2 : 0, p_cards: cards }).then(({ data, error }) => { if (error) throw error; return data as string; });
      setPriv(false);
      join(`P-${code}`, privStake, mode === "deals" ? 2 : 0);
    } catch (e) {
      showToast(errText(e));
    }
    setBusy(false);
  };
  const joinPrivate = () => {
    const c = joinCode.trim().toUpperCase();
    if (c.length !== 6) return showToast("Enter the 6-character code");
    setPriv(false);
    join(`P-${c}`, 0, 0);
  };

  const realCount = Object.values(counts).reduce((a, b) => a + b, 0);
  // Realistic dynamic online player count in the 32-42 range as requested (drifting naturally)
  const displayOnline = Math.max(32, Math.min(42, 33 + ((drift * 2 + (gameId.charCodeAt(0) % 5)) % 9) + realCount));

  return (
    <div className="pb-28 fadein">
      <Header
        title={game.name}
        sub={game.meta}
        onBack={nav.back}
        icon={<div className="w-11 h-11 rounded-xl grid place-items-center overflow-hidden scale-90" style={{ background: `linear-gradient(160deg,${game.from},${game.to})` }}><div className="scale-[.6]"><GameIcon id={game.id} /></div></div>}
        right={online
          ? <div className="text-[11px] text-neon-400 flex items-center gap-1"><Users size={14} />{displayOnline} online</div>
          : null}
      />
      <div className="px-4">
        {activeHere && active && (
          <button onClick={() => nav.push(active.route)} className="w-full mb-3 rounded-2xl p-3 flex items-center gap-3 text-left border border-neon-400/40 active:scale-[.98] transition-transform" style={{ background: "linear-gradient(90deg,#14532d,#15803d)" }}>
            <span className="flex-1 min-w-0">
              <span className="block text-[11px] uppercase tracking-wider text-white/70">You're still at a table</span>
              <span className="block font-semibold truncate">{active.title}</span>
            </span>
            <span className="rounded-full bg-white text-slate-900 font-bold text-sm px-4 py-1.5 shrink-0">Rejoin</span>
          </button>
        )}
        {rummy && (
          <>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-white/5 mb-2">
              {(Object.keys(RUMMY_MODES) as RummyMode[]).map((k) => (
                <button key={k} onClick={() => { setMode(k); setPrivAmt(""); }} className={`rounded-xl py-2 text-xs font-medium ${mode === k ? "btn-green" : "text-white/70"}`}>{RUMMY_MODES[k].short}</button>
              ))}
            </div>
            <div className="text-[11px] text-[var(--ink-soft)] mb-3 px-1">{RUMMY_MODES[mode].about.replace("80", String(maxPts))}{cards === 21 ? " 21 cards from three decks + 3 printed jokers, up to 5 players. Jokers: every card of the cut rank, the same-suit card above (upper) and below (lower), and printed jokers. Declare with 3 pure sequences (a 3 Naali counts) and the rest in sets / sequences — or 3× 3 Naali, 8 Doubles, or 8 jokers. Drop 30, middle drop 70, full hand 120. Value cards (the cut card, upper, lower): 1 = 10, 2 = 30, 3 = 50 points; a marriage (all three) = 100 — paid by every player who didn't drop." : ""}</div>
          </>
        )}
        {gameId === "ludo" && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white/5 mb-3">
            {([4, 2] as const).map((n) => (
              <button key={n} onClick={() => setLudoN(n)} className={`rounded-xl py-2 text-sm font-medium ${ludoN === n ? "btn-green" : "text-white/70"}`}>
                {n === 4 ? "4 Players" : "2 Players (1 vs 1)"}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {(["All", "Low", "Mid", "High"] as const).map((s) => (
              <button key={s} onClick={() => setStake(s)} className={`pill px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${stake === s ? "btn-green" : "bg-white/5 text-white/80"}`}>
                {s === "All" ? "All Tables" : `${s} Stakes`}
              </button>
            ))}
          </div>
          <button onClick={() => setPriv(true)} className="hidden lg:inline-flex btn-green pill px-4 py-2 text-xs font-semibold items-center gap-1.5 shrink-0">
            <Users size={15} /> Private Table
          </button>
        </div>
        <div className="mt-4 card divide-y divide-white/5 lg:bg-transparent lg:border-0 lg:shadow-none lg:divide-y-0 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:gap-3.5">
          {tables.map((t, i) => {
            const real = counts[countKey(t.buyIn, t.deals)] ?? 0;
            // Realistic player distribution across stakes (4-6 on low stakes, 2-3 on high stakes)
            const simTableSeated = Math.max(1, Math.min(5, 5 - Math.floor(i / 2) + ((drift + i) % 2)));
            const tableSeated = real > 0 ? real : simTableSeated;
            const full = false;
            return (
              <div key={t.id} className="flex items-center gap-3 p-3.5 lg:card lg:p-4 lg:hover:bg-white/[0.06] transition">
                <Avatar size={36} emoji={["👨🏽", "🧔🏾", "👩🏻", "👨🏻‍🦱", "👩🏽‍🦱", "🧑🏼", "👨🏽"][i % 7]} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm lg:text-[15px] font-medium truncate">
                    {rummy ? (mode === "points" ? `${inr(t.buyIn)} per point` : `${inr(t.buyIn)} entry`) : online ? `Boot ${inr(t.buyIn)}` : `Table ${t.id}`}
                    {rummy && <span className="text-white/50 font-normal"> • {mode === "deals" ? `Best of ${t.deals}` : RUMMY_MODES[mode].short}</span>}
                  </div>
                  <div className="text-[11px] lg:text-xs text-[var(--ink-soft)] truncate">
                    {online
                      ? <>{tableSeated > 0 ? <span className="text-neon-400">{tableSeated} playing now</span> : "Be the first"}{rummy && mode === "points" ? ` • buy-in ${inr(t.buyIn * maxPts)}` : ""}</>
                      : <>{t.seated}/{t.seats} Players • {inr(t.buyIn)} Entry</>}
                  </div>
                </div>
                {isActiveRow(t.id, t.buyIn, t.deals) && active ? (
                  <button onClick={() => nav.push(active.route)} className="pill px-4 py-2 text-xs font-bold bg-gradient-to-b from-amber-300 to-amber-500 text-slate-900 animate-pulse shrink-0">Rejoin</button>
                ) : (
                  <button disabled={full} onClick={() => join(online ? `S-${t.buyIn}` : t.id, t.buyIn, t.deals)} className={`pill px-5 py-2 text-xs shrink-0 ${full ? "bg-white/10 text-white/60" : "btn-green"}`}>
                    {full ? "Full" : online ? "Play" : "Join"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 text-[11px] lg:text-xs text-white/40 text-center">
          {online ? "Real players at the same stake sit together. Cards are dealt by the server." : null}
        </div>
      </div>
      <div className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] md:max-w-[760px] p-4 bg-gradient-to-t from-[#080c26] via-[#080c26] to-transparent">
        <button onClick={() => setPriv(true)} className="btn-green w-full py-3.5 rounded-2xl flex items-center justify-center gap-2"><Users size={18} /> Private Table</button>
      </div>
      <Sheet open={priv} onClose={() => setPriv(false)} title="Private Table">
        {online || gameId === "ludo" || gameId === "chess" ? (
          <>
            <div className="text-sm text-[var(--ink-soft)]">
              {gameId === "ludo"
                ? `Play with friends only. ${ludoN === 2 ? "1 vs 1 (switch above); the game starts when your friend joins." : "Up to 4 players (switch above); it starts when the table is full, or you start it with 2 or 3 in."}`
                : gameId === "chess" ? "Play a friend, 1 vs 1: the game starts when they join with your code. Colours are drawn at random, 10 minutes each; the winner takes both entries less the platform fee."
                : rummy ? "Play with friends only. You're the host: start the game whenever 2 or more are in (it starts by itself when 6 are)."
                : "Play with friends only. A game starts when at least 2 players are in."}
            </div>
            <div className="text-xs text-white/60 mt-4">{rummy ? `${RUMMY_MODES[mode].short} • ` : ""}{rummy && mode === "points" ? "Coins per point" : rummy || gameId === "ludo" || gameId === "chess" ? "Entry" : "Boot"}</div>
            <div className="grid grid-cols-3 gap-2 mt-2">
              {privEntries.map((b) => (
                <button key={b} onClick={() => setPrivAmt(String(b))} className={`card py-3 text-center text-sm ${privStake === b ? "ring-2 ring-neon-400" : ""}`}>{inr(b)}</button>
              ))}
            </div>
            <label className="card mt-2 px-4 py-2.5 flex items-center gap-2">
              <span className="text-xs text-white/60 shrink-0">Custom 🪙</span>
              <input
                value={privAmt}
                inputMode="numeric"
                placeholder={`Min ${privMin}`}
                onChange={(e) => setPrivAmt(e.target.value.replace(/\D/g, "").slice(0, 9))}
                className="flex-1 min-w-0 bg-transparent outline-none text-right font-semibold"
              />
            </label>
            <div className="text-[11px] text-white/45 mt-1.5">
              {rummy && mode === "points" ? `Buy-in ${inr(privStake * maxPts)} (${maxPts} points max). ` : ""}You set the amount — friends who join with your code play at it.
            </div>
            <button disabled={busy} onClick={createPrivate} className="btn-green w-full py-3.5 rounded-2xl mt-4">{busy ? "Creating…" : "Create & get invite code"}</button>
            <div className="flex items-center gap-3 my-5 text-xs text-white/40"><div className="flex-1 h-px bg-white/10" />or join a friend<div className="flex-1 h-px bg-white/10" /></div>
            <div className="flex gap-2">
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="INVITE CODE" className="flex-1 min-w-0 w-full card px-4 py-3 bg-transparent outline-none tracking-[0.3em] font-semibold placeholder:tracking-normal placeholder:font-normal" />
              <button onClick={joinPrivate} className="btn-ghost rounded-2xl px-5 text-sm shrink-0">Join</button>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm text-[var(--ink-soft)]">Practice table code. Invite-only multiplayer for {game.name} arrives when it moves to the server.</div>
            <div className="mt-4 card p-4 flex items-center justify-between">
              <div className="text-2xl font-bold tracking-[0.3em]">{localCode}</div>
              <button onClick={() => navigator.clipboard?.writeText(localCode)} className="btn-ghost pill px-3 py-1.5 text-xs flex items-center gap-1"><Copy size={14} /> Copy</button>
            </div>
            <button onClick={() => { setPriv(false); join("P-" + localCode, privEntries[1]); }} className="btn-green w-full py-3.5 rounded-2xl mt-5">Start Table</button>
          </>
        )}
      </Sheet>
    </div>
  );
}

export function Notifications({ nav }: { nav: Nav }) {
  return (
    <div className="pb-10 fadein">
      <Header title="Notifications" onBack={nav.back} />
      <div className="px-4 space-y-2.5">
        {NOTIFICATIONS.map((n, i) => (
          <div key={i} className="card p-3.5 flex gap-3">
            <div className="w-10 h-10 rounded-full bg-white/5 grid place-items-center shrink-0">{i === 1 ? <Star size={18} className="text-gold-400" /> : <Bell size={18} className="text-neon-400" />}</div>
            <div className="flex-1">
              <div className="flex items-center gap-2 text-sm font-medium">{n.title}{n.unread && <span className="w-2 h-2 rounded-full bg-rose-500" />}</div>
              <div className="text-xs text-[var(--ink-soft)] mt-0.5">{n.body}</div>
              <div className="text-[10px] text-white/40 mt-1">{n.when}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

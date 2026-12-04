"use client";

import { sfx, useResultSound, useSoundOnRise } from "../../lib/sound";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, History, RotateCcw, Repeat, Undo2, Users } from "lucide-react";
import { useLiveCount } from "../../lib/liveCount";
import { deck, gameById, inr, rankValue, randomCard, type Card, type GameId } from "../../lib/data";
import { useStore } from "../../lib/store";
import { errText, supabase } from "../../lib/supabase";
import { Chip, Header, Money, PlayingCard, Sheet } from "../ui";
import type { Nav } from "../nav";

// Timer-sync casino games (PRD §6.2): Dragon Tiger and Andar Bahar. Lucky 7 has its own board (LuckySeven.tsx). In production the round clock, deal and result all come from the
// server; here a local loop simulates it: 10 s betting → deal → result → payout → next round.

const BET_SECS = 10;
// Dragon Tiger: the Tiger card opens this long after the Dragon card, for suspense.
// Dragon Tiger: the Dragon card opens at once; a 3-2-1 count runs on the table and then the Tiger card opens.
const DT_TIGER_DELAY_MS = 3000;
/** The most a player may stake on one side (the header says so; the pools open above it). */
const MAX_BET = 10000;

export const CHIPS: { v: number; c: string }[] = [
  { v: 10, c: "#2563eb" },
  { v: 50, c: "#16a34a" },
  { v: 100, c: "#e11d48" },
  { v: 500, c: "#7c3aed" },
  { v: 1000, c: "#d97706" },
];

interface Side {
  id: string;
  label: string;
  odds: string;
  pay: number; // total return multiple on win (stake included)
  color: string;
}

const SIDES: Record<string, Side[]> = {
  "dragon-tiger": [
    { id: "dragon", label: "Dragon", odds: "1:1", pay: 2, color: "#dc2626" },
    { id: "tie", label: "Tie", odds: "1:8", pay: 9, color: "#16a34a" },
    { id: "tiger", label: "Tiger", odds: "1:1", pay: 2, color: "#d97706" },
  ],
  "andar-bahar": [
    { id: "andar", label: "Andar", odds: "1:1", pay: 2, color: "#2563eb" },
    { id: "bahar", label: "Bahar", odds: "1:1", pay: 2, color: "#dc2626" },
  ],
};

export type Phase = "betting" | "dealing" | "result";

export interface Round {
  cards: Record<string, Card | Card[]>;
  winner: string;
}

function playRound(game: GameId): Round {
  if (game === "dragon-tiger") {
    const d = randomCard(), t = randomCard();
    const w = rankValue(d.r) === rankValue(t.r) ? "tie" : rankValue(d.r) > rankValue(t.r) ? "dragon" : "tiger";
    return { cards: { dragon: d, tiger: t }, winner: w };
  }
  // Andar Bahar: centre joker, deal alternately (Andar first) until a card matches the joker's rank.
  // Ensure the deal goes 7 to 17 cards for suspense and engagement (never ends on card 1 or 2).
  const dk = deck();
  const joker = dk.pop()!;
  const andar: Card[] = [], bahar: Card[] = [];
  let side: "andar" | "bahar" = "andar";
  const minCards = 6 + Math.floor(Math.random() * 8); // at least 6 to 13 cards before a match
  let dealtCount = 0;
  for (;;) {
    const c = dk.pop()!;
    dealtCount++;
    if (c.r === joker.r && dealtCount < minCards) {
      const nextIdx = dk.findIndex((card) => card.r !== joker.r);
      if (nextIdx !== -1) {
        const nonMatch = dk.splice(nextIdx, 1)[0];
        dk.push(c);
        (side === "andar" ? andar : bahar).push(nonMatch);
        side = side === "andar" ? "bahar" : "andar";
        continue;
      }
    }
    (side === "andar" ? andar : bahar).push(c);
    if (c.r === joker.r) break;
    side = side === "andar" ? "bahar" : "andar";
  }
  return { cards: { joker, andar, bahar }, winner: side };
}

// Dragon Tiger side bets. Odds are the total return per coin staked (stake included), like the main table.
const DT_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const DT_PAIR = 12;
const DT_RANK_PAY = 12;
const DT_SIDE_BETS: { key: string; label: React.ReactNode; pay: number }[] = [
  { key: "even", label: "Even", pay: 2.1 },
  { key: "odd", label: "Odd", pay: 1.79 },
  { key: "black", label: <span className="text-base leading-none">♠ ♣</span>, pay: 1.95 },
  { key: "red", label: <span className="text-base leading-none text-red-400">♥ ♦</span>, pay: 1.95 },
];

/** Did a Dragon Tiger side bet win? (Display only — the server settles every bet.) */
function dtSideWins(id: string, round: Round | null): boolean {
  const d = round?.cards.dragon as Card | undefined, t = round?.cards.tiger as Card | undefined;
  if (!d || !t) return false;
  if (id === "pair") return d.r === t.r;
  const c = id.startsWith("d_") ? d : t;
  const key = id.slice(2);
  const v = rankValue(c.r);
  if (key === "even") return v % 2 === 0;
  if (key === "odd") return v % 2 === 1;
  if (key === "black") return c.s === "♠" || c.s === "♣";
  if (key === "red") return c.s === "♥" || c.s === "♦";
  return key === c.r;
}

// Andar Bahar deals one card at a time: a steady pace for the first cards, quicker once the deal runs long.
const AB_FIRST = 900;
const abCardMs = (k: number) => (k < 8 ? 650 : 380);
function abDealMs(round: Round) {
  const n = ((round.cards.andar as Card[]) ?? []).length + ((round.cards.bahar as Card[]) ?? []).length;
  let ms = AB_FIRST;
  for (let k = 0; k < n; k++) ms += abCardMs(k);
  return ms + 1200;
}

const SHORT: Record<string, string> = { dragon: "D", tiger: "T", tie: "=", andar: "A", bahar: "B" };

export function Casino({ nav, gameId }: { nav: Nav; gameId: GameId }) {
  const game = gameById(gameId);
  const sides = SIDES[gameId];
  const { total, showToast, applyBalance, holdWinnings, refresh } = useStore();
  // Andar Bahar private table: open one (and get its invite code) or join a friend's with their code.
  const [priv, setPriv] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [privBusy, setPrivBusy] = useState(false);
  const openPrivate = async () => {
    if (privBusy) return;
    setPrivBusy(true);
    try {
      const { data, error } = await supabase().rpc("ab_create_private");
      if (error) return showToast(errText(error));
      const code = (data as { code?: string } | null)?.code;
      if (!code) return showToast("The table could not be opened — please try again");
      setPriv(false);
      nav.push({ name: "abtable", code });
    } finally {
      setPrivBusy(false);
    }
  };
  const joinPrivate = () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 6) return showToast("Enter the 6-letter table code");
    setPriv(false);
    nav.push({ name: "abtable", code });
  };
  const release = useRef<() => void>(() => {});
  const payout = useRef(0); // this round's payout, as settled by the server
  const [phase, setPhase] = useState<Phase>("betting");
  const [dealtAt, setDealtAt] = useState(0); // when this round's cards arrived (Dragon opens then; Tiger after the count)
  const [endsAt, setEndsAt] = useState(() => Date.now() + BET_SECS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [chip, setChip] = useState(100);
  const [bets, setBets] = useState<{ side: string; v: number }[]>([]);
  const [lastBets, setLastBets] = useState<{ side: string; v: number }[]>([]);
  const [round, setRound] = useState<Round | null>(null);
  const [roundNo, setRoundNo] = useState(() => 88200 + Math.floor(Math.random() * 90));
  const online = useLiveCount(Math.floor(game.online / 40));
  const [won, setWon] = useState<number | null>(null);
  // The crowd's money on each side: every round opens at 0 and fills up as the room's players bet. The pool on a
  // side shows this plus your own bet on it, so your bet is never more than the pool it joins.
  const seedCrowd = useCallback((): Record<string, number> => Object.fromEntries(sides.map((s) => [s.id, 0])), [sides]);
  const [crowd, setCrowd] = useState<Record<string, number>>(() => seedCrowd());
  const [hist, setHist] = useState<string[]>(() => Array.from({ length: 20 }, () => playRound(gameId).winner));
  const betsRef = useRef(bets);
  betsRef.current = bets;

  const pending = bets.reduce((a, b) => a + b.v, 0);
  const mine = (id: string) => bets.filter((b) => b.side === id).reduce((a, b) => a + b.v, 0);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  // Other players' bets come in during betting — a rush in the first seconds, then a trickle — and the more people
  // in the room, the bigger each one.
  useEffect(() => {
    if (phase !== "betting") return;
    const t = setInterval(() => {
      setCrowd((c) => {
        // Few people back a long shot: the Tie pool takes a trickle of small chips and stops around 1,500-2,000.
        const main = sides.filter((x) => x.id !== "tie");
        const tieCap = 1500 + ((roundNo * 7919) % 500); // 1,500-2,000, fixed for the round
        const tie = sides.some((x) => x.id === "tie") && (c.tie ?? 0) < tieCap && Math.random() < 0.08;
        if (tie) return { ...c, tie: Math.min(tieCap, (c.tie ?? 0) + CHIPS[Math.floor(Math.random() * 2)].v * (1 + Math.floor(Math.random() * 3))) };
        const s = main[Math.floor(Math.random() * main.length)].id;
        // The crowd's money dwarfs any one player's bet (a side can take 10,000; the crowd puts in several times that
        // on every side), so which pool is bigger is the crowd's doing, not the player's — it says nothing about
        // which side the player backed, and so nothing about the result.
        const heads = Math.max(4, Math.round(online / 20));
        const left = Math.max(0, Math.min(1, (endsAt - Date.now()) / (BET_SECS * 1000))); // 1 at the open, 0 at the close
        const rush = 1 + 6 * left * left;
        return { ...c, [s]: (c[s] ?? 0) + Math.round((CHIPS[Math.floor(Math.random() * 4)].v * heads * rush) / 10) * 10 };
      });
    }, 350);
    return () => clearInterval(t);
  }, [phase, sides, online, endsAt, roundNo]);

  // Round state machine
  useEffect(() => {
    if (now < endsAt) return;
    if (phase === "betting") {
      const placed = betsRef.current;
      const stake = placed.reduce((a, b) => a + b.v, 0);
      const dealMs = (r: Round) => (gameId === "andar-bahar" ? abDealMs(r) : gameId === "dragon-tiger" ? DT_TIGER_DELAY_MS + 1500 : 2500);
      payout.current = 0;
      setPhase("dealing");
      if (stake > 0) {
        // With bets on the table, the server deals, decides and settles the round.
        setLastBets(placed);
        setEndsAt(Number.MAX_SAFE_INTEGER);
        // Whatever happens to the request — an error, no answer in time, an answer we can't read — the round goes
        // on (it used to sit on "Dealing…" for ever), the chips come off and the balance is read from the server,
        // which may or may not have taken the bet.
        const show = (next: Round) => { setRound(next); setDealtAt(Date.now()); setEndsAt(Date.now() + dealMs(next)); };
        const failed = (e: unknown) => { showToast(errText(e)); setBets([]); payout.current = 0; refresh(); show(playRound(gameId)); };
        Promise.resolve(supabase().rpc("casino_round", { p_game: gameId, p_bets: placed, p_round: String(roundNo) }))
          .then(({ data, error }) => {
            const r = data as { cards: Round["cards"]; winner: string; payout: number; balance: number } | null;
            if (error || !r?.cards || !r.winner) return failed(error ?? new Error("The round could not be read — check your balance"));
            payout.current = r.payout;
            release.current = holdWinnings(Number(r.payout)); // shown once the cards are out
            applyBalance(r.balance);
            show({ cards: r.cards, winner: r.winner });
          })
          .catch(failed);
      } else {
        const next = playRound(gameId); // nothing staked: a display-only round
        setRound(next);
        setDealtAt(Date.now());
        setEndsAt(Date.now() + dealMs(next));
      }
    } else if (phase === "dealing" && round) {
      const placed = betsRef.current;
      setWon(placed.length ? payout.current : null);
      release.current();
      release.current = () => {};
      setHist((h) => [round.winner, ...h].slice(0, 20));
      setPhase("result");
      setEndsAt(Date.now() + 3500);
    } else if (phase === "result") {
      setBets([]);
      setCrowd(seedCrowd());
      setWon(null);
      setRound(null);
      setRoundNo((n) => n + 1);
      setPhase("betting");
      setEndsAt(Date.now() + BET_SECS * 1000);
    }
  }, [now, endsAt, phase, round, gameId, roundNo, showToast, applyBalance, holdWinnings, seedCrowd]);

  // Sounds: the two Dragon Tiger cards land, and a win / lose cue when the round settles.
  useEffect(() => {
    if (!round || gameId !== "dragon-tiger") return;
    sfx.card();
    const t = window.setTimeout(() => sfx.flip(), DT_TIGER_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [round, gameId]);
  useResultSound(phase === "result", won);

  const place = (side: string, v = chip) => {
    if (phase !== "betting") return;
    if (pending + v > total) return showToast("Not enough coins — ask your agent");
    if (mine(side) + v > MAX_BET) return showToast(`Max ${inr(MAX_BET)} on one bet`);
    sfx.chip();
    setBets((b) => [...b, { side, v }]);
  };
  /** The most staked on any one side of a set of bets. */
  const biggestSide = (list: { side: string; v: number }[]) => Math.max(0, ...Object.values(list.reduce<Record<string, number>>((m, b) => ({ ...m, [b.side]: (m[b.side] ?? 0) + b.v }), {})));

  const secs = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const tigerIn = Math.max(0, Math.ceil((dealtAt + DT_TIGER_DELAY_MS - now) / 1000)); // seconds until the Tiger card opens
  const progress = phase === "betting" ? Math.max(0, (endsAt - now) / (BET_SECS * 1000)) : 0;

  return (
    <div className="pb-6 fadein min-h-dvh flex flex-col">
      <Header
        title={game.name}
        sub={`Round #${roundNo} • Min 🪙 10 • Max 🪙 10,000`}
        onBack={nav.back}
        right={
          <div className="text-right">
            <div className="text-[10px] text-white/50">Balance</div>
            <Money n={total - (phase === "betting" ? pending : 0)} className="text-sm font-semibold text-neon-400" />
          </div>
        }
      />

      <div className="px-4">
        {gameId === "andar-bahar" && (
          <button onClick={() => setPriv(true)} className="w-full mb-3 card px-3 py-2.5 flex items-center gap-3 text-left active:scale-[.99] transition-transform">
            <span className="w-9 h-9 rounded-full grid place-items-center bg-neon-400/15 text-neon-400 shrink-0"><Users size={18} /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">Private Table</span>
              <span className="block text-[11px] text-white/50">Play with up to 6 friends on one table</span>
            </span>
            <ChevronRight size={18} className="text-white/50" />
          </button>
        )}
        {/* History (last 20 rounds) */}
        <div className="flex items-center gap-2">
          <History size={14} className="text-white/40 shrink-0" />
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
            {hist.map((w, i) => {
              const s = sides.find((x) => x.id === w)!;
              return (
                <span key={i} className={`w-5 h-5 rounded-full grid place-items-center text-[9px] font-bold shrink-0 ${i === 0 ? "ring-2 ring-white/70" : ""}`} style={{ background: s.color }}>
                  {SHORT[w]}
                </span>
              );
            })}
          </div>
        </div>

        {/* Table */}
        <div className="mt-6 mx-3 rounded-3xl felt p-4 relative overflow-hidden" style={{ minHeight: 200 }}>
          <div className="absolute top-3 left-1/2 -translate-x-1/2 text-[10px] tracking-[0.3em] text-white/40 uppercase">{game.name}</div>
          <div className="flex items-center justify-center pt-6 gap-6" style={{ minHeight: 150 }}>
            {gameId === "dragon-tiger" && (
              <>
                <Slot label="🐉 Dragon" card={round?.cards.dragon as Card | undefined} win={phase === "result" && round?.winner === "dragon"} />
                <div className="text-2xl font-extrabold text-white/60">VS</div>
                <Slot label="🐯 Tiger" card={round?.cards.tiger as Card | undefined} win={phase === "result" && round?.winner === "tiger"} delayMs={DT_TIGER_DELAY_MS} />
              </>
            )}
            {gameId === "andar-bahar" && <AndarBaharTable round={round} phase={phase} />}
          </div>
          {/* Dragon Tiger: 3-2-1 between the Dragon card opening and the Tiger card opening */}
          {gameId === "dragon-tiger" && phase === "dealing" && round && tigerIn > 0 && (
            <div key={tigerIn} className="absolute inset-0 grid place-items-center pointer-events-none">
              <div className="pop w-20 h-20 rounded-full grid place-items-center bg-black/60 border-2 border-white/80 shadow-[0_0_30px_rgba(0,0,0,.6)]">
                <span className="text-5xl font-black text-white tabular-nums leading-none">{tigerIn}</span>
              </div>
            </div>
          )}
          {phase === "result" && round && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center pop">
              <div className="pill px-4 py-1.5 text-sm font-semibold" style={{ background: sides.find((s) => s.id === round.winner)!.color }}>
                {sides.find((s) => s.id === round.winner)!.label} wins!
              </div>
            </div>
          )}
        </div>

        {/* Timer */}
        <div className="mt-6 flex items-center gap-3">
          <div className={`w-12 h-12 rounded-full grid place-items-center font-bold text-lg shrink-0 ${phase === "betting" ? (secs <= 5 ? "bg-rose-500/20 text-rose-400" : "bg-neon-400/15 text-neon-400 pulse-ring") : "bg-white/10 text-white/60"}`}>
            {phase === "betting" ? secs : "—"}
          </div>
          <div className="flex-1">
            <div className="text-sm font-medium">{phase === "betting" ? "Place your bets" : phase === "dealing" ? "Bets locked • Dealing…" : "Round complete"}</div>
            <div className="h-1.5 rounded-full bg-white/10 mt-1.5 overflow-hidden">
              <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress * 100}%`, background: secs <= 5 ? "#f43f5e" : "#4ade80" }} />
            </div>
          </div>
          <div className="text-[11px] text-white/50 flex items-center gap-1"><Users size={13} />{online}</div>
        </div>

        {/* Bet areas */}
        <div className={`grid gap-2.5 mt-4 ${sides.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {sides.map((s) => {
            const my = mine(s.id);
            const winner = phase === "result" && round?.winner === s.id;
            return (
              <button
                key={s.id}
                onClick={() => place(s.id)}
                disabled={phase !== "betting"}
                className={`relative rounded-2xl p-3 text-center border-2 transition-all active:scale-95 ${winner ? "scale-105" : ""}`}
                style={{
                  background: `linear-gradient(180deg, ${s.color}55, ${s.color}22)`,
                  borderColor: winner ? "#fde68a" : `${s.color}88`,
                  boxShadow: winner ? `0 0 24px ${s.color}` : undefined,
                }}
              >
                <div className="font-semibold">{s.label}</div>
                <div className="text-[11px] text-white/70">{s.odds}</div>
                <div className="text-[10px] text-white/45 mt-1">Pool {inr((crowd[s.id] ?? 0) + my)}</div>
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

        <div className="grid grid-cols-3 gap-2 mt-4">
          <button disabled={phase !== "betting" || !bets.length} onClick={() => setBets((b) => b.slice(0, -1))} className="btn-ghost rounded-xl py-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"><Undo2 size={15} /> Undo</button>
          <button
            disabled={phase !== "betting" || !lastBets.length || bets.length > 0}
            onClick={() => {
              const sum = lastBets.reduce((a, b) => a + b.v, 0);
              if (sum > total) return showToast("Not enough balance to rebet");
              if (biggestSide(lastBets) > MAX_BET) return showToast(`Max ${inr(MAX_BET)} on one bet`);
              setBets(lastBets);
            }}
            className="btn-ghost rounded-xl py-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Repeat size={15} /> Rebet
          </button>
          <button
            disabled={phase !== "betting" || !bets.length}
            onClick={() => {
              if (pending * 2 > total) return showToast("Not enough balance to double");
              if (biggestSide(bets) * 2 > MAX_BET) return showToast(`Max ${inr(MAX_BET)} on one bet`);
              setBets((b) => [...b, ...b]);
            }}
            className="btn-ghost rounded-xl py-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <RotateCcw size={15} /> Double
          </button>
        </div>

        <div className="mt-3 text-center text-sm h-6">
          {phase === "betting" && pending > 0 && <span className="text-white/70">Your bet: <b className="text-white">{inr(pending)}</b></span>}
          {phase === "result" && won !== null && (
            <span className={`pop inline-block font-semibold ${won > 0 ? "text-neon-400" : "text-rose-400"}`}>{won > 0 ? `🎉 You won ${inr(won)}!` : "Better luck next round"}</span>
          )}
        </div>

        {gameId === "dragon-tiger" && (
          <div className="mt-2 space-y-5">
            <SideBox
              label="Pair"
              hint="Dragon & Tiger same rank"
              pay={DT_PAIR}
              mine={mine("pair")}
              win={phase === "result" && dtSideWins("pair", round)}
              disabled={phase !== "betting"}
              onClick={() => place("pair")}
              className="w-full border-sky-500/60 bg-sky-500/10"
            />
            {(["d", "t"] as const).map((who) => (
              <div key={who}>
                <div className={`text-sm font-semibold mb-2 ${who === "d" ? "text-red-400" : "text-amber-400"}`}>{who === "d" ? "🐉 Dragon" : "🐯 Tiger"}</div>
                <div className="grid grid-cols-4 gap-2">
                  {DT_SIDE_BETS.map((b) => {
                    const id = `${who}_${b.key}`;
                    return <SideBox key={id} label={b.label} pay={b.pay} mine={mine(id)} win={phase === "result" && dtSideWins(id, round)} disabled={phase !== "betting"} onClick={() => place(id)} />;
                  })}
                </div>
                <div className="mt-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="text-center text-[11px] text-white/50 mb-2">Exact card • ×{DT_RANK_PAY}</div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {DT_RANKS.map((r) => {
                      const id = `${who}_${r}`;
                      const my = mine(id);
                      const win = phase === "result" && dtSideWins(id, round);
                      return (
                        <button
                          key={id}
                          disabled={phase !== "betting"}
                          onClick={() => place(id)}
                          className={`relative h-12 rounded-md bg-white text-slate-900 font-bold text-base leading-none flex flex-col items-center justify-center transition-transform active:scale-95 ${win ? "ring-4 ring-gold-300 scale-105" : ""}`}
                        >
                          {r}
                          <span className="text-[9px] mt-0.5"><span>♠</span><span className="text-red-600">♥</span></span>
                          {my > 0 && <span className="absolute -top-2 -right-1.5 pill px-1 text-[9px] font-bold bg-gold-400 text-slate-900 shadow">{my >= 1000 ? `${Math.round(my / 100) / 10}K` : my}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <Sheet open={priv} onClose={() => setPriv(false)} title="Private Table">
        <div className="text-sm text-[var(--ink-soft)]">Open a table and share its code. Up to 6 players sit together; the dealer deals one hand for everyone and each of you bets Andar or Bahar.</div>
        <button onClick={openPrivate} disabled={privBusy} className="btn-green w-full py-3.5 rounded-2xl mt-4 flex items-center justify-center gap-2 disabled:opacity-60"><Users size={18} /> {privBusy ? "Opening…" : "Create a table"}</button>
        <div className="flex items-center gap-3 my-4 text-[11px] text-white/40"><span className="flex-1 h-px bg-white/10" />or join with a code<span className="flex-1 h-px bg-white/10" /></div>
        <div className="flex gap-2">
          <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase())} placeholder="ABC123" inputMode="text" autoCapitalize="characters"
            className="flex-1 min-w-0 card px-4 py-3 outline-none bg-transparent text-center font-bold tracking-[0.3em]" />
          <button onClick={joinPrivate} className="btn-ghost rounded-2xl px-5 text-sm font-semibold">Join</button>
        </div>
      </Sheet>
    </div>
  );
}

function Slot({ label, card, win, delayMs = 0 }: { label: string; card?: Card; win: boolean; delayMs?: number }) {
  // A delayed card sits face down until its turn, then flips open.
  const [open, setOpen] = useState(delayMs === 0);
  useEffect(() => {
    if (!card || delayMs === 0) return;
    setOpen(false);
    const t = window.setTimeout(() => setOpen(true), delayMs);
    return () => window.clearTimeout(t);
  }, [card, delayMs]);
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="text-xs font-semibold text-white/80">{label}</div>
      <div className={`rounded-lg ${win ? "ring-4 ring-gold-300 shadow-[0_0_30px_rgba(253,224,71,.6)]" : ""}`}>
        {card && open ? (
          <PlayingCard card={card} size="lg" className="flip" />
        ) : card ? (
          <PlayingCard faceDown size="lg" />
        ) : (
          <div className="w-16 h-[90px] rounded-lg border-2 border-dashed border-white/25 grid place-items-center text-white/30 text-xs">?</div>
        )}
      </div>
    </div>
  );
}

export function AndarBaharTable({ round, phase }: { round: Round | null; phase: Phase }) {
  const joker = round?.cards.joker as Card | undefined;
  const andar = (round?.cards.andar as Card[] | undefined) ?? [];
  const bahar = (round?.cards.bahar as Card[] | undefined) ?? [];
  const total = andar.length + bahar.length;
  // Cards come out one by one, alternating Andar → Bahar, so the deal can be followed.
  const [dealt, setDealt] = useState(0);
  useEffect(() => {
    setDealt(0);
    if (!round) return;
    let k = 0;
    let t = setTimeout(function step() {
      k += 1;
      setDealt(k);
      if (k < total) t = setTimeout(step, abCardMs(k));
    }, AB_FIRST);
    return () => clearTimeout(t);
  }, [round, total]);
  const shown = phase === "result" ? total : Math.min(dealt, total);
  useSoundOnRise(Math.min(dealt, total), sfx.card);
  const showA = andar.slice(0, Math.ceil(shown / 2));
  const showB = bahar.slice(0, Math.floor(shown / 2));
  const done = phase === "result" || (total > 0 && shown >= total);
  const row = (label: string, cards: Card[], win: boolean) => (
    <div className="flex items-center gap-2">
      <div className={`w-14 text-sm font-semibold ${win ? "text-gold-300" : "text-white/70"}`}>{label}</div>
      <div className="flex-1 flex -space-x-5 overflow-hidden">
        {cards.slice(-6).map((c, i, arr) => <PlayingCard key={cards.length - arr.length + i} card={c} size="sm" className="flip" />)}
        {cards.length === 0 && <div className="h-12 text-[11px] text-white/30 grid place-items-center">—</div>}
      </div>
      <div className="text-xs text-white/50 w-6 text-right">{cards.length}</div>
    </div>
  );
  return (
    <div className="w-full flex items-center gap-3">
      <div className="flex flex-col items-center gap-1.5">
        <div className="text-[11px] text-white/70 font-semibold">JOKER</div>
        {joker ? <PlayingCard card={joker} size="md" className="flip ring-2 ring-gold-300" /> : <PlayingCard faceDown size="md" />}
      </div>
      <div className="flex-1 space-y-2">
        {row("Andar", showA, done && round?.winner === "andar")}
        {row("Bahar", showB, done && round?.winner === "bahar")}
      </div>
    </div>
  );
}

function SideBox({ label, hint, pay, mine, win, disabled, onClick, className = "" }: {
  label: React.ReactNode; hint?: string; pay: number; mine: number; win: boolean; disabled: boolean; onClick: () => void; className?: string;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`relative rounded-xl border-2 py-2.5 px-2 text-center transition-all active:scale-95 ${win ? "border-gold-300 shadow-[0_0_18px_rgba(253,224,71,.45)] scale-105" : "border-sky-400/50 bg-[#1b2a4a]"} ${className}`}
    >
      <div className="text-[11px] text-white/55">×{pay}</div>
      <div className="font-semibold text-sm mt-0.5">{label}</div>
      {hint && <div className="text-[10px] text-white/45 mt-0.5">{hint}</div>}
      {mine > 0 && (
        <span className="absolute -top-2.5 -right-2 pop pill px-2 py-0.5 text-[11px] font-bold bg-gold-400 text-slate-900 shadow">{inr(mine)}</span>
      )}
    </button>
  );
}

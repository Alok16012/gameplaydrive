"use client";

import { useEffect, useState } from "react";
import { supabase } from "./supabase";

// Admin game settings (app_settings.games, set from /admin → Game Config). The database enforces the parts that
// matter (closed games, bet limits, daily limits); the app reads them to show "Closed" tiles and to pace bots and
// work out fees in the browser-played games.

export interface GameSettings {
  enabled?: boolean;
  min_bet?: number;
  max_bet?: number;
  rake?: number;
  turn?: number;
  blind_limit?: number;
  bot_speed?: "slow" | "normal" | "fast";
  outcome_mode?: "fair" | "force_win" | "force_loss";
}
type All = Record<string, GameSettings>;

let cache: { at: number; p: Promise<All> } | null = null;
let latest: All = {};

export function loadGameSettings(): Promise<All> {
  if (cache && Date.now() - cache.at < 60000) return cache.p;
  // game_settings_public() (migration 127) is app_settings.games without the house-only fields; players can no
  // longer read the table itself. A database from before 127 has no such function: read the row as before.
  const p = (async () => {
    const sb = supabase();
    const r = await sb.rpc("game_settings_public");
    if (!r.error) { latest = (r.data ?? {}) as All; return latest; }
    if (r.error.code !== "PGRST202") return latest;
    const { data } = await sb.from("app_settings").select("value").eq("key", "games").maybeSingle();
    if (data) latest = (data.value ?? {}) as All;
    return latest;
  })().catch(() => latest);
  cache = { at: Date.now(), p };
  return p;
}

/** Settings key for a game id (both Rummy variants share "rummy"). */
const key = (id: string) => (id === "rummy21" ? "rummy" : id);

export function useGameSettings(): All {
  const [s, setS] = useState<All>(latest);
  useEffect(() => { loadGameSettings().then(setS); }, []);
  return s;
}

export const isClosed = (s: All, id: string) => {
  const k = id === "rummy21" ? "rummy" : id;
  if (s[k]?.enabled !== undefined) return s[k]?.enabled === false;
  return false;
};
export const latestSettings = () => latest;

// Games the Super Admin / agent locked for this player (migration 115). The server refuses them anyway; the app marks
// the tiles and says why instead of opening the game.
let myLocks = new Set<string>();
let locksCache: { at: number; p: Promise<Set<string>> } | null = null;
/** Lock key for a game id (migration 122: Rummy 13 and 21 Card are separate switches). */
export const lockKey = (id: string) => id;
export function loadMyLocks(): Promise<Set<string>> {
  if (locksCache && Date.now() - locksCache.at < 30000) return locksCache.p;
  const p = Promise.resolve(supabase().rpc("my_locked_games"))
    .then(({ data, error }) => (error ? myLocks : (myLocks = new Set((data ?? []) as string[]))))
    .catch(() => myLocks);
  locksCache = { at: Date.now(), p };
  return p;
}
export const isLockedForMe = (id: string) => myLocks.has(lockKey(id));

/**
 * The games this player can open, in lobby order: open in Game Config and not switched off for them or anyone above
 * them (migrations 115, 122 — the server refuses the rest anyway). Null until both are loaded, so a closed game never
 * flashes up and disappears.
 */
export function useVisibleGames<T extends { id: string }>(all: readonly T[]): T[] | null {
  const [state, setState] = useState<{ s: All; l: Set<string> } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([loadGameSettings(), loadMyLocks()]).then(([s, l]) => { if (alive) setState({ s, l }); });
    return () => { alive = false; };
  }, []);
  if (!state) return null;
  return all.filter((g) => !isClosed(state.s, g.id) && !state.l.has(lockKey(g.id)));
}
export function useMyLocks(): Set<string> {
  const [s, setS] = useState<Set<string>>(myLocks);
  useEffect(() => { loadMyLocks().then(setS); }, []);
  return s;
}
/** Platform fee as a fraction (e.g. 0.1), falling back to the game's default. */
export const feeOf = (s: All, id: string, defPct: number) => Math.min(25, Math.max(0, s[key(id)]?.rake ?? defPct)) / 100;
/** Multiplier for bot thinking time: slow 1.6×, normal 1×, fast 0.55×. */
export const botPace = (s: All, id: string) => ({ slow: 1.6, normal: 1, fast: 0.55 })[s[key(id)]?.bot_speed ?? "normal"];

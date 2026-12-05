// JILI games through the iGaming SoftAPI (https://world-casino-api.com/api/v1): the whole JILI catalogue (brand 49)
// in the app. Free play (demo) needs nothing but our token; real-coin play (launch + bet callbacks) needs a
// whitelisted server IP and GGR credit on the SoftAPI account — not wired up yet.

import { createCipheriv, createDecipheriv } from "node:crypto";
import { rpc, selectOne } from "./supabaseAdmin";

import { BROKEN_LOGO, NO_FREE_PLAY } from "./jiliCatalog";

/** demo: free play offered (JILI has coins-only games). */
export interface JiliGameInfo { uid: string; name: string; category: string; logo: string | null; demo: boolean }

/** Games the Super Admin switched off (Admin → JILI Games, app_settings 'jili_games', migration 111). */
export async function jiliHidden(): Promise<Set<string>> {
  const r = await selectOne<{ value: { hidden?: string[] } }>("app_settings", "select=value&key=eq.jili_games").catch(() => null);
  return new Set((r?.value?.hidden ?? []).map(String));
}

const BASE = () => process.env.SOFTAPI_URL ?? "https://world-casino-api.com/api/v1";
/** The SoftAPI accounts we launch from: JILI (SOFTAPI_TOKEN / JILI_SECRET) and Bharat Matka (MATKA_TOKEN /
 *  MATKA_SECRET) — each provider is licensed on its own account with its own token and secret. */
export type Provider = "jili" | "matka" | "9w";
export const PROVIDER_NAME: Record<Provider, string> = { jili: "JILI", matka: "Bharat Matka", "9w": "9Wickets" };
/** Bharat Matka is one game on its account (brand 202). */
export const MATKA_UID = "1001325";
// On 2026-12-01 SoftAPI merged the three accounts into the JILI one ("Merged accounts 886 and 887 into 872"): 9Wickets
// and Bharat Matka now exist only there, its GGR wallet pays for all three, and the old Matka / 9Wickets tokens
// answer "Game not available" with an empty wallet (which showed as "9Wickets is resting"). So every provider uses
// the main account's token and secret. SOFTAPI_SPLIT_ACCOUNTS=1 goes back to one account per provider.
const SPLIT = () => process.env.SOFTAPI_SPLIT_ACCOUNTS === "1";
const ownToken = (p: Provider) => (p === "matka" ? process.env.MATKA_TOKEN : p === "9w" ? process.env.NINE_TOKEN : process.env.SOFTAPI_TOKEN);
const ownSecret = (p: Provider) => (p === "matka" ? process.env.MATKA_SECRET : p === "9w" ? process.env.NINE_SECRET : process.env.JILI_SECRET);
const TOKEN = (p: Provider = "jili") => {
  const t = SPLIT() ? ownToken(p) : process.env.SOFTAPI_TOKEN;
  if (!t) throw new Error(`${PROVIDER_NAME[p]} is not set up on this server`);
  return t;
};

/** SoftAPI's categories are spelt many ways ("Slot", "Slots", "SLot", "flash", "Fish"…): one label each. */
function category(c: string) {
  const k = c.toLowerCase();
  if (k.startsWith("slot")) return "Slots";
  if (k.startsWith("fish")) return "Fishing";
  if (k === "crash") return "Crash";
  if (k === "mines") return "Mines";
  if (k === "flash" || k === "instant") return "Mini games";
  return "Table & Casino"; // table, card, casino
}

let cache: { at: number; games: JiliGameInfo[] } | null = null;
/** Every JILI game on our account, fetched at most once an hour (SoftAPI allows 20 list calls a minute). */
export async function jiliGames(): Promise<JiliGameInfo[]> {
  if (cache && Date.now() - cache.at < 60 * 60 * 1000) return cache.games;
  const r = await fetch(`${BASE()}/games?token=${encodeURIComponent(TOKEN())}&brand_id=49&limit=500`, { cache: "no-store" });
  const j = (await r.json()) as { code: number; msg?: string; data?: { games?: { game_uid: string; name: string; category: string; logo?: string; brand_id: number }[] } };
  if (j.code !== 0 || !j.data?.games) {
    if (cache) return cache.games; // keep serving the last good list
    throw new Error(j.msg ?? "Could not load JILI games");
  }
  const games: JiliGameInfo[] = j.data.games.filter((x) => x.brand_id === 49).map((x) => {
    const uid = String(x.game_uid);
    return { uid, name: x.name.trim(), category: category(x.category ?? ""), logo: x.logo && !BROKEN_LOGO.has(uid) ? x.logo : null, demo: !NO_FREE_PLAY.has(uid) };
  });
  // A game without a picture ("Boxing King Exclusive", "Fortune Gems 500"…) borrows its base game's: the longest
  // other game name it starts with that has one.
  const byName = games.filter((g) => g.logo).sort((a, b) => b.name.length - a.name.length);
  for (const g of games) {
    if (g.logo) continue;
    const base = byName.find((o) => o.uid !== g.uid && g.name.toLowerCase().startsWith(o.name.toLowerCase() + " "));
    if (base) g.logo = base.logo;
  }
  cache = { at: Date.now(), games };
  return games;
}

/** A free-play URL for a JILI game on our account (no coins involved). */
export async function jiliDemoUrl(uid: string): Promise<string> {
  const [games, hidden] = await Promise.all([jiliGames(), jiliHidden()]);
  if (!games.some((g) => g.uid === uid) || hidden.has(uid)) throw new Error("This game is not available");
  if (NO_FREE_PLAY.has(uid)) throw new Error("This game has no free play — play it with coins");
  const r = await fetch(`${BASE()}/demo?token=${encodeURIComponent(TOKEN())}&game_uid=${encodeURIComponent(uid)}`, { cache: "no-store" });
  const text = (await r.text()).trim();
  if (!text.startsWith("http")) {
    let msg = "The game could not be opened";
    try {
      const e = JSON.parse(text) as { code?: number; msg?: string };
      msg = e.code === 1008 ? "This game has no free play — play it with coins" : e.msg ?? msg;
    } catch { /* plain text */ }
    throw new Error(msg);
  }
  return text;
}

// ---- Real-coin play (migration 112): play currency VND ----

/** Fresh INR member offset (400000+) so players previously registered under VND (200000+) launch cleanly in INR. */
const MEMBER_OFFSET = 400000;

const secret = (p: Provider = "jili") => {
  const s = (SPLIT() ? ownSecret(p) : process.env.JILI_SECRET) ?? "";
  if (s.length !== 32) throw new Error(`${PROVIDER_NAME[p]} with coins is not set up yet`);
  return s;
};
/** SoftAPI's payload encryption: AES-256-ECB, PKCS7, Base64. */
export function softEncrypt(obj: unknown, key = secret()) {
  const c = createCipheriv("aes-256-ecb", Buffer.from(key, "utf8"), null);
  return Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), "utf8")), c.final()]).toString("base64");
}
export function softDecrypt(b64: string, key = secret()) {
  const d = createDecipheriv("aes-256-ecb", Buffer.from(key, "utf8"), null);
  return JSON.parse(Buffer.concat([d.update(Buffer.from(b64, "base64")), d.final()]).toString("utf8"));
}

export const COIN_TO_VND = Number(process.env.JILI_COIN_TO_VND ?? 1);
/** Play currency and coins-to-currency rate per provider: all providers play in INR (1 coin = ₹1) by default. */
const CURRENCY = (p: Provider) => (p === "jili" ? process.env.JILI_CURRENCY ?? "INR" : "INR");
const RATE = (p: Provider) => (p === "jili" && CURRENCY("jili") === "VND" ? COIN_TO_VND : 1);

/** Is real-coin JILI configured on this server? */
export const jiliRealReady = (p: Provider = "jili") =>
  ((SPLIT() ? ownSecret(p) : process.env.JILI_SECRET) ?? "").length === 32 && !!(SPLIT() ? ownToken(p) : process.env.SOFTAPI_TOKEN)
  && !!process.env.SOFTAPI_PROXY_KEY && !!process.env.JILI_CALLBACK_KEY;

/** Most coins a launch may carry: SoftAPI wants GGR credit against the launch balance.
 *  For JILI (VND) it is ~5%; for Bharat Matka (INR) SoftAPI requires ~1% GGR in USDT. */
/** The cap changes only when the GGR wallet does: one lookup per minute serves every launch in it. */
const capCache = new Map<Provider, { at: number; p: Promise<number> }>();
function launchCap(p: Provider = "jili"): Promise<number> {
  const c = capCache.get(p);
  if (c && Date.now() - c.at < 60000) return c.p;
  const q = fetchLaunchCap(p).catch((e) => { capCache.delete(p); throw e; });
  capCache.set(p, { at: Date.now(), p: q });
  return q;
}
async function fetchLaunchCap(p: Provider): Promise<number> {
  const r = await fetch(`${BASE()}/ggr-balance?token=${encodeURIComponent(TOKEN(p))}`, { cache: "no-store" });
  const j = (await r.json().catch(() => null)) as { code?: number; data?: { wallet?: number } } | null;
  const usdt = Number(j?.data?.wallet ?? 0);
  const isVnd = CURRENCY(p) === "VND";
  const perUsdt = isVnd ? Number(process.env.SOFTAPI_VND_RATE ?? 25000) : Number(process.env.SOFTAPI_INR_RATE ?? 90);
  const ggrMargin = p === "matka" ? 0.01 : 0.05;
  return Math.floor((usdt / ggrMargin) * perUsdt * 0.95); // 5% buffer below SoftAPI rejection threshold
}

/** Launch a JILI game (or Bharat Matka, p = "matka") with the player's coins; returns the game URL. */
export async function jiliLaunch(userId: string, uid: string, p: Provider = "jili"): Promise<{ url: string; balance: number; coins: number; balanceVnd: number }> {
  if (p === "matka") {
    if (uid !== MATKA_UID) throw new Error("This game is not available");
  } else {
    const [games, hidden] = await Promise.all([jiliGames(), jiliHidden()]);
    if (!games.some((g) => g.uid === uid) || hidden.has(uid)) throw new Error("This game is not available");
  }
  // Everything the launch needs, at once (one after another this took over a second before SoftAPI was even asked).
  const [, , w, capVnd, num] = await Promise.all([
    rpc("game_guard", { g: p, amount: 0, check_size: false }), // closed for maintenance?
    rpc("player_game_guard", { p_uid: userId, p_game: p }), // locked for this player (115, 122)?
    selectOne<{ coins: number }>("wallets", `select=coins&user_id=eq.${userId}`),
    launchCap(p),
    rpc<number>("jili_player_num", { p_user: userId }),
  ]);
  const coins = Math.floor(Number(w?.coins ?? 0));
  if (coins < 1) throw new Error("Not enough coins — ask your agent");

  const rate = RATE(p);
  const playerVnd = Math.floor(coins * rate);
  if (capVnd < rate) throw new Error(`${PROVIDER_NAME[p]} is resting for a moment — please try again later`);

  const balanceVnd = Math.min(playerVnd, capVnd);
  const balance = Math.floor(balanceVnd / rate); // coins taken into game
  const site = process.env.JILI_SITE_URL ?? "https://www.khelobaazi.in";
  const payload = {
    user_id: String(num + MEMBER_OFFSET),
    balance: String(balanceVnd),
    game_uid: uid,
    token: TOKEN(p),
    timestamp: Date.now(),
    return: `${site}/`,
    callback: `${site}/api/jili/callback?k=${process.env.JILI_CALLBACK_KEY}&p=${p}`,
    currency_code: CURRENCY(p),
    language: "en",
  };
  const proxy = process.env.SOFTAPI_PROXY_URL ?? "https://srv2101978.hstgr.cloud/softapi";
  // The game's own server can be down on the provider's side ("Game provider is temporarily unavailable" in the
  // SoftAPI launch log): then SoftAPI doesn't answer and the proxy gives up after 30 s with a 502. Don't keep the
  // player on a spinner that long — the browser gives up at 25 s and blames the connection. Give it 15 s, and say
  // what it is. A launch only tells SoftAPI the balance; no coins have moved.
  const down = `${PROVIDER_NAME[p]} is not answering right now — its game server is down on the provider's side. No coins were taken. Please try again later.`;
  let r: Response;
  try {
    r = await fetch(proxy, {
      method: "POST",
      headers: { "content-type": "application/json", "x-proxy-key": process.env.SOFTAPI_PROXY_KEY ?? "" },
      body: JSON.stringify({ token: TOKEN(p), payload: softEncrypt(payload, secret(p)) }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    console.warn(`${p} launch got no answer:`, e instanceof Error ? e.message : e);
    throw new Error(down);
  }
  const j = (await r.json().catch(() => null)) as { code?: number; msg?: string; error?: string; data?: { url?: string } } | null;
  if (j?.code !== 0 || !j.data?.url) {
    console.warn(`${p} launch failed:`, r.status, j?.code, j?.msg ?? j?.error);
    if (r.status >= 502 || /temporarily unavailable|upstream/i.test(`${j?.msg ?? ""} ${j?.error ?? ""}`)) throw new Error(down);
    throw new Error(j?.code === 1 ? `${PROVIDER_NAME[p]} is resting for a moment — please try again later` : j?.msg || "The game could not be opened");
  }
  return { url: j.data.url, balance, coins, balanceVnd };
}

/** A notice that must be refused outright (answered 403, not retried). */
export class CallbackRefused extends Error {}

/**
 * One settle notice from SoftAPI into the ledger. A notice encrypted with the account's secret can only have come
 * from SoftAPI; a plain one is vouched for by nothing but the key in the callback URL. Until we have seen that every
 * real notice arrives encrypted (jili_tx.enc records it, with the sender's address), plain ones are still taken;
 * set JILI_REQUIRE_ENCRYPTED=1 to refuse them.
 */
export async function jiliCallback(body: Record<string, unknown>, p: Provider = "jili", from: { ip?: string | null } = {}) {
  const enc = typeof body.payload === "string";
  if (!enc && process.env.JILI_REQUIRE_ENCRYPTED === "1") throw new CallbackRefused("plain notice refused");
  let n: Record<string, unknown>;
  try {
    n = (enc ? softDecrypt(body.payload as string, secret(p)) : body) as Record<string, unknown>;
  } catch {
    // A round started on a provider's old account (before the merge) is still signed with that account's secret.
    const old = ownSecret(p) ?? "";
    try {
      if (old.length !== 32 || old === secret(p)) throw new Error("no other secret");
      n = softDecrypt(body.payload as string, old) as Record<string, unknown>;
    } catch {
      throw new CallbackRefused("notice could not be decrypted");
    }
  }
  // 9Wickets sends session events (session_start / transfer / session_end), never bets: nothing to settle here —
  // coins move at launch and cash out (nineLaunch / nineCashout).
  if (p === "9w") { console.log("9w event:", n.event, n.session_id, n.action, n.after_amount); return { ok: true }; }
  const raw = Number(n.member_account);
  const member = raw >= 400000 ? raw - 400000 : raw >= 200000 ? raw - 200000 : raw;
  const rawBet = Number(n.bet_amount ?? 0);
  const rawWin = Number(n.win_amount ?? 0);
  const rawCredit = n.credit_amount != null ? Number(n.credit_amount) : null;

  // Convert the play currency (VND for JILI, INR for Matka) back to coins for the ledger
  const rate = RATE(p);
  const betCoins = rawBet / rate;
  const winCoins = rawWin / rate;
  const creditCoins = rawCredit != null ? rawCredit / rate : null;

  const args = {
    p_serial: String(n.serial_number ?? ""),
    p_member: member,
    p_game_uid: n.game_uid != null ? String(n.game_uid) : n.game_id != null ? String(n.game_id) : null,
    p_game_name: n.game_name != null ? String(n.game_name) : null,
    p_round: n.game_round != null ? String(n.game_round) : null,
    p_bet: betCoins,
    p_win: winCoins,
    p_credit: creditCoins,
    p_label: p === "matka" ? "Matka" : "JILI", // the ledger note's game ("Matka • Bharat Matka • Round #…")
  };
  try {
    return await rpc<Record<string, unknown>>("jili_settle", { ...args, p_enc: enc, p_ip: from.ip ?? null });
  } catch (e) {
    // A database from before migration 129 has no p_enc / p_ip: settle the old way rather than lose the round.
    if (e instanceof Error && /Could not find the function/i.test(e.message)) return rpc<Record<string, unknown>>("jili_settle", args);
    throw e;
  }
}

// ------------------------------------------------------------------------------------------------- 9Wickets
// A transfer-wallet sportsbook (migration 121): coins go into the 9Wickets wallet at launch (balance > 0), the player
// bets inside, and what is left comes back at cash out (balance < 0, after an inquiry with balance 0). One open
// session per player; the SoftAPI wallet is per player (user_id), so a stray balance is picked up at the next cash out.
const NINE_UID = "11539";
interface NineReply { code?: number; msg?: string; data?: { url?: string; session_id?: number | string; after_amount?: number | string; before_amount?: number | string; action?: string } }

async function nineTransfer(num: number, balance: number, transferId: string): Promise<NineReply> {
  const site = process.env.JILI_SITE_URL ?? "https://www.khelobaazi.in";
  const payload = {
    user_id: String(num + MEMBER_OFFSET), balance: String(balance), game_uid: NINE_UID, symbol: "9W", token: TOKEN("9w"), timestamp: Date.now(),
    return: `${site}/`, callback: `${site}/api/jili/callback?k=${process.env.JILI_CALLBACK_KEY}&p=9w`, currency_code: "INR", language: "en", transfer_id: transferId,
  };
  const proxy = process.env.SOFTAPI_PROXY_URL ?? "https://srv2101978.hstgr.cloud/softapi";
  const r = await fetch(proxy, {
    method: "POST", headers: { "content-type": "application/json", "x-proxy-key": process.env.SOFTAPI_PROXY_KEY ?? "" },
    body: JSON.stringify({ token: TOKEN("9w"), payload: softEncrypt(payload, secret("9w")) }), cache: "no-store",
  });
  const j = (await r.json().catch(() => null)) as NineReply | null;
  if (!j) throw new Error("9Wickets did not answer — please try again");
  return j;
}

/** Most coins a session may take in: 9Wickets bills 13.5% of a session's loss from the GGR wallet. */
export async function nineCap(): Promise<number> {
  const r = await fetch(`${BASE()}/ggr-balance?token=${encodeURIComponent(TOKEN("9w"))}`, { cache: "no-store" });
  const j = (await r.json().catch(() => null)) as { data?: { wallet?: number } } | null;
  const usdt = Number(j?.data?.wallet ?? 0);
  return Math.floor((usdt * Number(process.env.SOFTAPI_INR_RATE ?? 88) / 0.135) * 0.95);
}

export interface NineSession { id: number; coins_in: number; coins_out: number | null; session_id: string | null; status: string; launched_at: string }
/** The player's open session, or null (PostgREST renders a function's empty composite result as a row of nulls). */
export async function nineOpen(userId: string): Promise<NineSession | null> {
  const r = await rpc<NineSession | null>("nw_open", { p_user: userId });
  return r && r.id != null ? r : null;
}

/** Move coins into 9Wickets and open the sportsbook. A session still open from before is cashed out first.
 *  If coins is omitted, takes the player's full wallet balance up to the launch cap. */
export async function nineLaunch(userId: string, coins?: number): Promise<{ url: string; session: number; coins: number; walletCoins: number }> {
  // Start from an empty 9Wickets wallet: whatever is still there (an open session, or coins left by an earlier exit
  // that didn't finish) comes back to the player first. Then a failed launch below knows exactly what reached 9Wickets.
  if (await nineOpen(userId)) await nineCashout(userId);
  else {
    const pre = await nineTransfer(await rpc<number>("jili_player_num", { p_user: userId }), 0, `inq-pre-${Date.now()}`);
    if (pre.code === 0 && Math.floor(Number(pre.data?.after_amount ?? 0)) > 0) await nineCashout(userId);
  }
  const cap = await nineCap();
  if (cap < 10) throw new Error("9Wickets is resting for a moment — please try again later");

  const w = await selectOne<{ coins: number }>("wallets", `select=coins&user_id=eq.${userId}`);
  const walletCoins = Math.floor(Number(w?.coins ?? 0));
  if (walletCoins < 10) throw new Error("At least 10 coins are required to play 9Wickets");

  const toTake = Math.min(coins && coins >= 10 ? coins : walletCoins, cap, walletCoins);
  if (toTake < 10) throw new Error("At least 10 coins are required to play 9Wickets");

  const num = await rpc<number>("jili_player_num", { p_user: userId });
  const sid = await rpc<number>("nw_start", { p_user: userId, p_coins: toTake });
  try {
    const j = await nineTransfer(num, toTake, `in-${sid}`);
    if (j.code !== 0 || !j.data?.url) throw new Error(j.code === 1 ? "9Wickets is resting for a moment — please try again later" : j.msg || "9Wickets could not be opened");
    await rpc("nw_opened", { p_id: sid, p_session: j.data.session_id != null ? String(j.data.session_id) : null });
    return { url: j.data.url, session: sid, coins: toTake, walletCoins };
  } catch (e) {
    // The credit may have reached 9Wickets even though the launch failed (an upstream error after the transfer): ask
    // what is there and take it back before refunding, or the coins would be paid twice (refund now + cash out later).
    // The wallet was empty before this launch, so anything there now is this launch's credit.
    const why = e instanceof Error ? e.message : String(e);
    try {
      const inq = await nineTransfer(num, 0, `inq-fail-${sid}-${Date.now()}`);
      if (inq.code !== 0) throw new Error("9Wickets wallet could not be checked");
      const left = Math.floor(Number(inq.data?.after_amount ?? 0));
      if (left > 0) {
        const out = await nineTransfer(num, -left, `undo-${sid}-${Date.now()}`);
        if (out.code !== 0) throw new Error(out.msg || "undo failed");
      }
      await rpc("nw_cancel", { p_id: sid, p_why: why }); // the coins taken for this launch go back
      if (left > toTake) await rpc("wallet_move", { p_uid: userId, p_amount: left - toTake, p_kind: "win", p_note: "9Wickets • Cash out" });
    } catch (e2) {
      // Can't tell: keep the session open — the next cash out settles exactly what 9Wickets holds.
      console.warn(`9w launch ${sid} failed and could not be undone:`, e2 instanceof Error ? e2.message : e2);
      await rpc("nw_opened", { p_id: sid, p_session: null }).catch(() => {});
    }
    throw e;
  }
}

/** Bring the player's 9Wickets balance back to their coins and close the session. */
export async function nineCashout(userId: string): Promise<{ coins: number; balance: number | null; session: number | null }> {
  const open = await nineOpen(userId);
  const num = await rpc<number>("jili_player_num", { p_user: userId });
  const inq = await nineTransfer(num, 0, `inq-${Date.now()}`);
  if (inq.code !== 0) throw new Error(inq.msg || "9Wickets did not answer — please try again");
  const left = Math.floor(Number(inq.data?.after_amount ?? 0));
  let got = 0;
  if (left > 0) {
    const out = await nineTransfer(num, -left, `out-${open?.id ?? "x"}-${Date.now()}`);
    if (out.code !== 0) throw new Error(out.msg || "Cash out failed — please try again");
    got = left;
  }
  if (!open) {
    // No session of ours, but coins were sitting in the 9Wickets wallet (an earlier cash out that didn't finish).
    if (got > 0) await rpc("wallet_move", { p_uid: userId, p_amount: got, p_kind: "win", p_note: "9Wickets • Cash out" });
    return { coins: got, balance: null, session: null };
  }
  const balance = await rpc<number>("nw_close", { p_id: open.id, p_coins: got });
  return { coins: got, balance, session: open.id };
}

export interface NineBet { bet_id?: number; status: string; sport?: string; competition?: string; event?: string; market?: string; selection?: string; side?: string; odds?: number; stake?: number; profit_loss?: number | null; placed_at?: string; settled_at?: string }
/** The player's match bets (last 7 days, newest first) from SoftAPI. */
export async function nineBets(userId: string): Promise<NineBet[]> {
  const num = await rpc<number>("jili_player_num", { p_user: userId });
  const r = await fetch(`${BASE()}/9w/transactions?token=${encodeURIComponent(TOKEN("9w"))}&user_id=${num + MEMBER_OFFSET}&page_size=100`, { cache: "no-store" });
  const j = (await r.json().catch(() => null)) as { code?: number; data?: { records?: NineBet[] } } | null;
  return j?.code === 0 ? j.data?.records ?? [] : [];
}

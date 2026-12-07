"use client";

import { LudoOnline } from "./games/LudoOnline";
import { ChessOnline } from "./games/ChessOnline";
import { keepOnline, recordLogin } from "../lib/loginEvent";
import { useAutoUpdate } from "../lib/autoUpdate";
import { claimSession, ensureSessionTag, useSingleSession } from "../lib/singleSession";
import { REJOIN_MS, markActive, touchActive } from "../lib/rejoin";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StoreProvider, useStore } from "../lib/store";
import { fmtPhone, loadMe, type Account } from "../lib/hierarchy";
import { refreshBotConfig } from "../lib/botpool";
import { supabase } from "../lib/supabase";
import { sfx, unlockAudio } from "../lib/sound";
import { BottomNav, GoHomeContext, Money, ScreenBoundary, SideNav, Toast, type Tab } from "./ui";
import { ArrowDownLeft, Plus } from "lucide-react";
import type { Nav, Route } from "./nav";
import { Login, Splash } from "./screens/Auth";
import { Games, Home, Lobby, Notifications, openGame } from "./screens/Main";
import { GameTile } from "./GameArt";
import { LOBBY_GAMES } from "../lib/data";
import { useVisibleGames } from "../lib/gameConfig";
import { AddCash, Transactions, WalletScreen } from "./screens/WalletScreens";
import { GameHistory, Help, More, ResponsibleGaming, Settings } from "./screens/Account";
import { Casino } from "./games/Casino";
import { AndarBaharPrivate } from "./games/AndarBaharPrivate";
import { LuckySeven } from "./games/LuckySeven";
import { CardTable } from "./games/CardTable";
import { TeenPattiClassic } from "./games/TeenPattiClassic";
import { PokerOnline } from "./games/PokerOnline";
import { RummyOnline } from "./games/RummyOnline";
import { BoardGame } from "./games/Board";
import { Aviator } from "./games/Aviator";
import { Roulette } from "./games/Roulette";
import { Blackjack } from "./games/Blackjack";
import { Plinko } from "./games/Plinko";
import { JiliGame, JiliLobby } from "./games/JiliGame";
import { NineWickets, useNineReturn } from "./games/NineWickets";
import { StockMarket } from "./games/StockMarket";
import { Cricket } from "./games/Cricket";
import { ForceChangePasswordModal } from "./ChangePasswordModal";

// Screens that show a Home icon next to Back: every game and game lobby.
const GAME_ROUTES = new Set<Route["name"]>(["lobby", "casino", "cricket", "aviator", "roulette", "blackjack", "plinko", "stockmarket", "cardtable", "rummy", "board", "jili", "jiliplay", "nine", "abtable"]);

const TAB_OF: Partial<Record<Route["name"], Tab>> = { home: "home", games: "games", wallet: "wallet", more: "more" };
// On tablet/desktop these screens spread across the window; every other menu screen sits in a readable column.
// Game screens (GAME_ROUTES except the lobby) keep the phone column they were designed for.
const FULL_WIDTH = new Set<Route["name"]>(["home", "games", "lobby"]);
const isWide = (name: Route["name"]) => !GAME_ROUTES.has(name) || name === "lobby";

function Shell() {
  const [auth, setAuth] = useState<"splash" | "login" | "in">("splash");
  const [forceChangePw, setForceChangePw] = useState(false);
  const [stack, setStack] = useState<Route[]>([{ name: "home" }]);
  const route = stack[stack.length - 1];
  const { signIn, signOut, showToast, refresh } = useStore();
  // Back from 9Wickets (it opens in this tab): the coins left in the 9Wickets wallet come home.
  useNineReturn(auth === "in", (coins) => { refresh(); if (coins > 0) showToast(`🪙 ${coins.toLocaleString("en-IN")} came back from 9Wickets`); });

  const enter = useCallback(async (p: Account) => {
    // The agent's name and the balance load side by side; the bot list is only needed inside a table, so Home
    // doesn't wait for it.
    void refreshBotConfig().catch(() => {});
    const [{ data: agent }] = await Promise.all([
      supabase().from("profiles").select("name").eq("id", p.parentId ?? "").maybeSingle(),
      refresh(),
    ]);
    void signIn({ id: p.id, code: p.code, name: p.name, first: p.name.split(" ")[0], phone: p.phone ? `+91 ${fmtPhone(p.phone)}` : p.username ? `@${p.username}` : "", agent: agent?.name ?? null });
    recordLogin();
    // If must_change_password flag is set, show the force-change modal before letting them play
    if (p.mustChangePassword) setForceChangePw(true);
    setAuth("in");
  }, [signIn, refresh]);

  const nav = useMemo<Nav>(
    () => ({
      push: (r) => { setStack((s) => [...s, r]); window.scrollTo(0, 0); },
      back: () => { setStack((s) => (s.length > 1 ? s.slice(0, -1) : [{ name: "home" }])); window.scrollTo(0, 0); },
      reset: (r) => { setStack([r]); window.scrollTo(0, 0); },
      logout: () => { setStack([{ name: "home" }]); setAuth("login"); signOut(); },
    }),
    [signOut],
  );

  // Rejoin: server tables keep your seat when the screen closes, so remember the one you're at and offer it on
  // Home. (Ludo, Chess and Blackjack mark themselves when a game is actually under way.)
  useEffect(() => {
    if (route.name === "rummy") markActive(route, `${route.cards === 21 ? "21 Card Rummy" : "Rummy"} • Table #${route.table}`, REJOIN_MS.rummy);
    else if (route.name === "cardtable" && route.game === "teen-patti") markActive(route, `Teen Patti • Boot 🪙 ${route.buyIn}`, REJOIN_MS.teenPatti);
    else if (route.name === "cardtable" && route.game === "poker") markActive(route, `Poker • Boot 🪙 ${route.buyIn}`, REJOIN_MS.poker);
    else if (route.name === "abtable") markActive(route, `Andar Bahar • Private ${route.code}`, REJOIN_MS.teenPatti);
    // While the table is open the rejoin window keeps resetting; it starts counting once you leave the screen.
    const t = setInterval(() => touchActive(route), 5000);
    return () => { touchActive(route); clearInterval(t); };
  }, [route]);

  // Sound: phones only allow audio after a touch, so wake the engine on the first tap; every
  // button gives a soft click unless it plays its own sound (data-sfx="off").
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      unlockAudio();
      const b = (e.target as Element | null)?.closest?.("button");
      if (b && !(b as HTMLButtonElement).disabled && !b.closest("[data-sfx='off']")) sfx.click();
    };
    document.addEventListener("pointerdown", onDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // The phone's back button / back gesture: the screens live in our own stack, not in the browser history, so
  // without this the browser would leave the site. Keep one extra history entry while signed in; each back press
  // pops a screen and puts the entry back. On the home screen the press is let through and the site closes.
  const stackRef = useRef(stack);
  stackRef.current = stack;
  useEffect(() => {
    if (auth !== "in") return;
    window.history.pushState({ gamehub: true }, "");
    const onPop = () => {
      const s = stackRef.current;
      if (s.length === 1 && s[0].name === "home") return void window.history.back();
      window.history.pushState({ gamehub: true }, "");
      setStack(s.length > 1 ? s.slice(0, -1) : [{ name: "home" }]);
      window.scrollTo(0, 0);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [auth]);

  // If the session ends while playing (expired, or signed out elsewhere), go back to the login screen
  // instead of leaving the player on a table whose requests would all be rejected.
  useEffect(() => {
    if (auth !== "in") return;
    const { data } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        setStack([{ name: "home" }]);
        setAuth("login");
      }
    });
    return () => data.subscription.unsubscribe();
  }, [auth]);

  // After the splash, resume a saved session if it belongs to an active player.
  // The saved session is looked up while the splash is on screen (not after it), so a returning player reaches Home
  // as soon as both are done.
  const mePromise = useRef<Promise<Account | null> | null>(null);
  useEffect(() => { mePromise.current ??= loadMe().catch(() => null); }, []);
  const splashRan = useRef(false); // the splash ends on its timer or on a tap: whichever comes first, once
  const splashDone = useCallback(async () => {
    if (splashRan.current) return;
    splashRan.current = true;
    const me = await (mePromise.current ?? loadMe().catch(() => null));
    if (me && me.role === "player" && me.status === "Active") { await ensureSessionTag("player"); return enter(me); }
    if (me) await supabase().auth.signOut();
    setAuth((a) => (a === "splash" ? "login" : a));
  }, [enter]);

  // Reload onto a newer deploy — never while a game table is open.
  useAutoUpdate(GAME_ROUTES.has(route.name) && route.name !== "lobby");
  // One device per account: signed in elsewhere → this device signs out.
  // Online / last online for the admin console.
  useEffect(() => (auth === "in" ? keepOnline() : undefined), [auth]);
  useSingleSession("player", auth === "in", () => { showToast("Signed out — this account was opened on another device"); nav.logout(); });

  if (auth === "splash") return <AppFrame hero><Splash onDone={splashDone} /></AppFrame>;
  if (auth === "login") return <AppFrame hero><Login onDone={async (p) => { await claimSession("player"); await enter(p); }} /></AppFrame>;

  const tab = TAB_OF[route.name];
  const goHome = () => nav.reset({ name: "home" });
  let screen: React.ReactNode;
  switch (route.name) {
    case "home": screen = <Home nav={nav} />; break;
    case "games": screen = <Games nav={nav} initial={route.category} />; break;
    case "lobby": screen = <Lobby nav={nav} gameId={route.game} />; break;
    case "aviator": screen = <Aviator nav={nav} />; break;
    case "cricket": screen = <Cricket nav={nav} matchId={route.matchId} />; break;
    case "roulette": screen = <Roulette nav={nav} />; break;
    case "blackjack": screen = <Blackjack nav={nav} />; break;
    case "plinko": screen = <Plinko nav={nav} />; break;
    case "jili": screen = <JiliLobby nav={nav} />; break;
    case "nine": screen = <NineWickets nav={nav} />; break;
    case "jiliplay": screen = <JiliGame key={route.uid} nav={nav} uid={route.uid} title={route.title} demo={route.demo !== false} provider={route.provider ?? "jili"} />; break;
    case "stockmarket": screen = <StockMarket nav={nav} />; break;
    case "abtable": screen = <AndarBaharPrivate key={route.code} nav={nav} code={route.code} />; break;
    case "casino": screen = route.game === "lucky-7" ? <LuckySeven nav={nav} /> : <Casino key={route.game} nav={nav} gameId={route.game} />; break;
    case "cardtable": screen = route.game === "teen-patti"
      ? <TeenPattiAuto key={route.table + route.buyIn} nav={nav} buyIn={route.buyIn} code={route.table.startsWith("P-") ? route.table.slice(2) : undefined} avoid={route.avoid} />
      : route.game === "poker"
      ? <PokerOnline key={route.table + route.buyIn} nav={nav} buyIn={route.buyIn} code={route.table.startsWith("P-") ? route.table.slice(2) : undefined} avoid={route.avoid} />
      : <CardTable nav={nav} gameId={route.game} table={route.table} buyIn={route.buyIn} />; break;
    case "rummy": screen = <RummyOnline key={route.table + route.mode + route.buyIn + (route.cards ?? 13)} nav={nav} mode={route.mode} stake={route.buyIn} deals={route.deals ?? 2} cards={route.cards ?? 13} code={route.table.startsWith("P-") ? route.table.slice(2) : undefined} avoid={route.avoid} />; break;
    case "board": screen = route.game === "ludo" && route.table.startsWith("P-")
      ? <LudoOnline key={route.table} nav={nav} code={route.table.slice(2)} entry={route.buyIn} />
      : route.game === "chess" && route.table.startsWith("P-")
      ? <ChessOnline key={route.table} nav={nav} code={route.table.slice(2)} entry={route.buyIn} />
      : <BoardGame key={route.table + route.buyIn + (route.players ?? 4)} nav={nav} gameId={route.game} table={route.table} buyIn={route.buyIn} players={route.players} />; break;
    case "wallet": screen = <WalletScreen nav={nav} />; break;
    case "addcash": screen = <AddCash nav={nav} defaultWithdraw={route.withdraw} />; break;
    case "txns": screen = <Transactions nav={nav} />; break;
    case "more": screen = <More nav={nav} />; break;
    case "history": screen = <GameHistory nav={nav} />; break;
    case "rg": screen = <ResponsibleGaming nav={nav} />; break;
    case "help": screen = <Help nav={nav} />; break;
    case "settings": screen = <Settings nav={nav} />; break;
    case "notifications": screen = <Notifications nav={nav} />; break;
  }

  const wide = isWide(route.name);
  const body = (
    <GoHomeContext.Provider value={GAME_ROUTES.has(route.name) ? goHome : null}>
      <ScreenBoundary key={stack.length + route.name + ("game" in route ? route.game : "")} where={route.name + ("game" in route ? `:${route.game}` : "")}><div>{screen}</div></ScreenBoundary>
    </GoHomeContext.Provider>
  );
  return (
    <AppFrame wide={wide}>
      {forceChangePw && <ForceChangePasswordModal onDone={() => setForceChangePw(false)} />}
      {wide ? (
        <div className="lg:flex">
          <SideNav tab={tab} onTab={(t) => nav.reset({ name: t })} onNotifications={() => nav.push({ name: "notifications" })} />
          <main className="flex-1 min-w-0">
            <div className={`mx-auto ${FULL_WIDTH.has(route.name) ? "md:px-4 lg:px-8 lg:max-w-[1280px]" : "md:max-w-[760px]"}`}>{body}</div>
          </main>
        </div>
      ) : (
        // Game screens are built for a phone column. On desktop that column stays in the middle of the window
        // (so the games' own centred bars and sheets line up) with navigation + wallet on the left and other
        // games on the right, instead of empty space.
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_430px_minmax(0,1fr)] lg:min-h-dvh">
          <div className="hidden lg:flex min-w-0">
            <SideNav tab={tab} onTab={(t) => nav.reset({ name: t })} onNotifications={() => nav.push({ name: "notifications" })} />
            <div className="hidden min-[1440px]:block flex-1 min-w-0 px-6 py-6">
              <WalletCard nav={nav} />
            </div>
          </div>
          <div className="game-col min-w-0 relative">{body}</div>
          <MoreGames nav={nav} />
        </div>
      )}
      {tab && <BottomNav tab={tab} onTab={(t) => nav.reset({ name: t })} />}
    </AppFrame>
  );
}

/** Desktop only: balance and coin buttons beside a game screen. */
function WalletCard({ nav }: { nav: Nav }) {
  const { total } = useStore();
  return (
    <div className="sticky top-6 ml-auto max-w-[280px] rounded-[20px] p-4 border border-white/10" style={{ background: "radial-gradient(120% 100% at 100% 0%, rgba(74,222,128,.14), transparent 50%), linear-gradient(135deg,#18225a,#101743)" }}>
      <div className="text-sm text-white/75">Coin Balance</div>
      <Money n={total} className="block text-2xl font-semibold mt-0.5 truncate" />
      <div className="text-[11px] text-white/50 mt-1">Virtual coins • no cash value</div>
      <div className="grid gap-2 mt-4">
        <button onClick={() => nav.push({ name: "addcash" })} className="btn-green pill py-2 text-sm flex items-center justify-center gap-1.5"><Plus size={15} strokeWidth={3} /> Get Coins</button>
        <button onClick={() => nav.push({ name: "addcash", withdraw: true })} className="pill py-2 text-sm font-semibold flex items-center justify-center gap-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40"><ArrowDownLeft size={15} strokeWidth={2.5} /> Withdraw Coins</button>
      </div>
    </div>
  );
}

/** Desktop only: the other games beside a game screen, one click to switch. */
function MoreGames({ nav }: { nav: Nav }) {
  const { showToast } = useStore();
  const visible = useVisibleGames(LOBBY_GAMES);
  // Switching leaves this game the same way Home does: back to Home, then into the new game.
  const go: Nav = { ...nav, push: (r) => { nav.reset({ name: "home" }); nav.push(r); } };
  return (
    <aside className="hidden lg:block min-w-0">
      <div className="sticky top-0 h-dvh overflow-y-auto no-scrollbar px-5 xl:px-8 py-6">
        <div className="font-semibold mb-3">More games</div>
        <div className="grid grid-cols-2 xl:grid-cols-3 gap-3 max-w-[460px]">
          {(visible ?? []).map((g) => <GameTile key={g.id} game={g} onClick={() => openGame(go, g, showToast)} />)}
        </div>
      </div>
    </aside>
  );
}

/** The app column: phone-width everywhere, or the whole window on tablet/desktop when `wide`. */
function AppFrame({ wide = false, hero = false, children }: { wide?: boolean; hero?: boolean; children: React.ReactNode }) {
  return (
    <>
      {hero && <DesktopHero />}
      <div className={`app${wide ? " app-wide" : hero ? " app-auth" : " app-game"}`}>
        {children}
        <Toast />
      </div>
    </>
  );
}

/** Desktop only: a welcome panel beside the sign-in column so the window isn't mostly empty. */
function DesktopHero() {
  const games = ["Cricket Exchange", "Rummy", "Teen Patti", "Poker", "Ludo", "Aviator", "Roulette", "Andar Bahar", "Dragon Tiger", "Blackjack"];
  return (
    <section className="hidden lg:flex flex-1 max-w-[640px] flex-col justify-center px-14 py-12">
      <div className="font-bold text-4xl tracking-tight"><span className="text-amber-400 mr-2">♠</span><span className="text-white">Khelo</span><span className="gold-text">baazi</span></div>
      <div className="mt-3 text-white/60 tracking-[.3em] text-sm uppercase">Play • Win • Together</div>
      <h1 className="mt-10 text-[44px] leading-[1.1] font-semibold">All your favourite games.<br /><span className="text-neon-400">One account. One wallet.</span></h1>
      <p className="mt-5 text-white/60 max-w-[480px]">Cricket, card tables, casino and board games with real players — sign in to jump straight into a table.</p>
      <div className="mt-8 flex flex-wrap gap-2 max-w-[520px]">
        {games.map((g) => <span key={g} className="pill px-3.5 py-1.5 text-sm bg-white/5 border border-white/10 text-white/80">{g}</span>)}
      </div>
    </section>
  );
}

export default function GameHubApp() {
  return (
    <StoreProvider>
      <div className="stage">
        <Shell />
      </div>
    </StoreProvider>
  );
}

/** Teen Patti on the realtime game server when it's up; otherwise the Supabase engine, so the game never stops. */
// Classic Teen Patti: dealt and settled by our own server (app/lib/teenpatti, /api/teenpatti).
function TeenPattiAuto(props: { nav: Nav; buyIn: number; code?: string; avoid?: string }) {
  return <TeenPattiClassic {...props} />;
}

"use client";

import { sfx } from "../lib/sound";
import { Component, createContext, useContext } from "react";

import { Bell, ChevronLeft, Gamepad2, Home, Menu, Wallet as WalletIcon } from "lucide-react";
import type { Card } from "../lib/data";
import { useStore } from "../lib/store";

/** Crisp inline SVG playing-card suit icon (never depends on system emoji/symbol fonts). */
export function SuitIcon({ suit, className = "inline-block w-[0.9em] h-[0.9em]" }: { suit: Card["s"] | string; className?: string }) {
  switch (suit) {
    case "♠":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
          <path d="M12 2C9 6.5 3.5 10 3.5 14.2c0 2.7 2.1 4.6 4.6 4.6 1.3 0 2.4-.6 3.1-1.5-.2 1.6-.9 3-2.2 4.2h6c-1.3-1.2-2-2.6-2.2-4.2.7.9 1.8 1.5 3.1 1.5 2.5 0 4.6-1.9 4.6-4.6C20.5 10 15 6.5 12 2z" />
        </svg>
      );
    case "♥":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
      );
    case "♦":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
          <path d="M12 2L4.5 12 12 22l7.5-10L12 2z" />
        </svg>
      );
    case "♣":
    default:
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
          <path d="M12 2.5a4.2 4.2 0 0 0-4.2 4.2c0 1.4.7 2.6 1.7 3.4a4.2 4.2 0 0 0-6 3.8 4.2 4.2 0 0 0 4.2 4.2c1.4 0 2.6-.7 3.4-1.7-.2 1.7-.9 3.3-2.1 4.6h6c-1.2-1.3-1.9-2.9-2.1-4.6.8 1 2 1.7 3.4 1.7a4.2 4.2 0 0 0 4.2-4.2 4.2 4.2 0 0 0-6-3.8c1-.8 1.7-2 1.7-3.4A4.2 4.2 0 0 0 12 2.5z" />
        </svg>
      );
  }
}

export function PlayingCard({
  card,
  size = "md",
  faceDown = false,
  selected = false,
  onClick,
  className = "",
  style,
}: {
  card?: Card;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  faceDown?: boolean;
  selected?: boolean;
  onClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const dims = {
    xs: "w-6 h-8 text-[9px] rounded-[4px]",
    sm: "w-9 h-12 text-[11px] rounded-md",
    md: "w-12 h-[68px] text-sm rounded-lg",
    lg: "w-16 h-[90px] text-lg rounded-lg",
    xl: "w-[74px] h-[104px] text-2xl rounded-xl",
  }[size];
  if (faceDown || !card) {
    return (
      <div
        onClick={onClick}
        style={style}
        className={`${dims} ${className} shrink-0 border-2 border-white/90 shadow-lg`}
      >
        <div
          className="w-full h-full rounded-[inherit]"
          style={{
            background:
              "repeating-linear-gradient(45deg, #b91c1c 0 4px, #991b1b 4px 8px)",
          }}
        />
      </div>
    );
  }
  const red = card.s === "♥" || card.s === "♦";
  return (
    <div
      onClick={onClick}
      style={style}
      className={`${dims} ${className} shrink-0 bg-white shadow-lg ${className.includes("absolute") ? "" : "relative"} select-none transition-transform ${
        selected ? "-translate-y-3 ring-2 ring-neon-400" : ""
      } ${onClick ? "cursor-pointer" : ""}`}
    >
      <div className={`absolute left-1 top-0.5 leading-none font-bold flex flex-col items-center ${red ? "text-red-600" : "text-slate-900"}`}>
        <div>{card.r}</div>
        <SuitIcon suit={card.s} className="w-[0.95em] h-[0.95em]" />
      </div>
      <div
        className={`absolute right-1 bottom-0.5 font-bold flex items-center justify-center ${red ? "text-red-600" : "text-slate-900"}`}
        style={{ fontSize: "1.6em", lineHeight: 1 }}
      >
        <SuitIcon suit={card.s} className="w-[0.95em] h-[0.95em]" />
      </div>
    </div>
  );
}

export function Chip({ value, color = "#e11d48", size = 36, active = false, onClick }: { value?: number | string; color?: string; size?: number; active?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick ? () => { sfx.chip(); onClick(); } : undefined}
      data-sfx="off"
      className={`relative rounded-full grid place-items-center font-bold text-white shrink-0 transition-transform ${active ? "-translate-y-1.5 ring-2 ring-gold-300" : ""}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.3,
        background: `radial-gradient(circle, ${color} 52%, transparent 53%), repeating-conic-gradient(#fff 0 12deg, ${color} 12deg 30deg)`,
        boxShadow: "0 4px 10px rgba(0,0,0,.45)",
      }}
    >
      <span className="rounded-full grid place-items-center" style={{ width: size * 0.62, height: size * 0.62, border: "1.5px dashed rgba(255,255,255,.7)" }}>
        {value}
      </span>
    </Tag>
  );
}

/** Set by the app shell while a game (or its lobby) is open: jumps straight back to Home. */
export const GoHomeContext = createContext<(() => void) | null>(null);

/** Home icon shown next to Back inside games; renders nothing elsewhere. */
export function HomeButton({ className = "w-9 h-9 grid place-items-center rounded-full hover:bg-white/5" }: { className?: string }) {
  const goHome = useContext(GoHomeContext);
  if (!goHome) return null;
  return (
    <button onClick={goHome} className={className} aria-label="Home">
      <Home size={20} />
    </button>
  );
}

export function Header({ title, sub, onBack, right, icon }: { title: string; sub?: string; onBack?: () => void; right?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-5 pb-3 bg-[#0b1030]">
      {onBack && (
        <button onClick={onBack} className="w-9 h-9 -ml-1 grid place-items-center rounded-full hover:bg-white/5" aria-label="Back">
          <ChevronLeft size={24} />
        </button>
      )}
      {onBack && <HomeButton className="w-9 h-9 -ml-2 grid place-items-center rounded-full hover:bg-white/5" />}
      {icon}
      <div className="flex-1 min-w-0">
        <div className="text-lg font-semibold leading-tight truncate">{title}</div>
        {sub && <div className="text-[11px] text-[var(--ink-soft)]">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export type Tab = "home" | "games" | "wallet" | "more";

export function BottomNav({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const items: { id: Tab; label: string; Icon: typeof Home }[] = [
    { id: "home", label: "Home", Icon: Home },
    { id: "games", label: "Games", Icon: Gamepad2 },
    { id: "wallet", label: "Wallet", Icon: WalletIcon },
    { id: "more", label: "More", Icon: Menu },
  ];
  return (
    <nav className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] md:max-w-none z-30 bg-[#0a0f2c] border-t border-white/5 pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-4">
        {items.map(({ id, label, Icon }) => {
          const on = tab === id;
          return (
            <button key={id} onClick={() => onTab(id)} className={`flex flex-col items-center gap-1 py-2.5 text-[11px] ${on ? "text-neon-400 font-semibold" : "text-[var(--ink-mute)]"}`}>
              <Icon size={22} strokeWidth={on ? 2.4 : 1.8} fill={on && id === "home" ? "currentColor" : "none"} />
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

const NAV_ITEMS: { id: Tab; label: string; Icon: typeof Home }[] = [
  { id: "home", label: "Home", Icon: Home },
  { id: "games", label: "Games", Icon: Gamepad2 },
  { id: "wallet", label: "Wallet", Icon: WalletIcon },
  { id: "more", label: "More", Icon: Menu },
];

/** Desktop (≥ 1024px) left-hand navigation; replaces the bottom tab bar there. */
export function SideNav({ tab, onTab, onNotifications }: { tab?: Tab; onTab: (t: Tab) => void; onNotifications: () => void }) {
  const { player, total } = useStore();
  return (
    <aside className="hidden lg:flex sticky top-0 h-dvh w-60 shrink-0 flex-col border-r border-white/5 bg-[#0a0f2c] px-4 py-6">
      <button onClick={() => onTab("home")} className="text-left font-bold text-xl tracking-tight px-2">
        <span className="text-amber-400 mr-1">♠</span><span className="text-white">Khelo</span><span className="gold-text">baazi</span>
      </button>
      <div className="mt-6 rounded-2xl border border-white/10 bg-white/[.04] px-3 py-3">
        <div className="text-[11px] text-white/50">Coin Balance</div>
        <Money n={total} className="block text-lg font-semibold mt-0.5 truncate" />
      </div>
      <nav className="mt-6 flex flex-col gap-1">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const on = tab === id;
          return (
            <button key={id} onClick={() => onTab(id)} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${on ? "bg-neon-400/10 text-neon-400 font-semibold" : "text-[var(--ink-soft)] hover:bg-white/5 hover:text-white"}`}>
              <Icon size={20} strokeWidth={on ? 2.4 : 1.8} />
              {label}
            </button>
          );
        })}
        <button onClick={onNotifications} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--ink-soft)] hover:bg-white/5 hover:text-white">
          <Bell size={20} strokeWidth={1.8} /> Notifications
        </button>
      </nav>
      {player && <div className="mt-auto px-2 text-xs text-white/40 truncate">Signed in as <span className="text-white/70">{player.name}</span></div>}
    </aside>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-center lg:items-center lg:p-6">
      <div className="absolute inset-0 bg-black/60 fadein" onClick={onClose} />
      {/* Height from the containing box (85%), not the screen: inside a turned table (Rummy, Teen Patti held
          upright) the box is only as tall as the phone is wide, so the sheet must fit that and scroll. */}
      <div className="absolute bottom-0 w-full max-w-[430px] md:max-w-[560px] lg:relative lg:bottom-auto lg:rounded-3xl lg:border lg:max-h-[88%] slideup rounded-t-3xl bg-[#111838] border-t border-white/10 p-5 pb-8 max-h-[88%] overflow-y-auto overscroll-contain">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        {title && <div className="text-lg font-semibold mb-4">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function Toast() {
  const { toast } = useStore();
  if (!toast) return null;
  return (
    <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[60] pop">
      <div className="px-4 py-2.5 rounded-full bg-white text-slate-900 text-sm font-semibold shadow-2xl whitespace-nowrap">{toast}</div>
    </div>
  );
}

export function Avatar({ emoji = "👨🏽", size = 40, ring = true }: { emoji?: string; size?: number; ring?: boolean }) {
  return (
    <div
      className={`rounded-full grid place-items-center shrink-0 ${ring ? "ring-2 ring-white/80" : ""}`}
      style={{ width: size, height: size, fontSize: size * 0.58, background: "linear-gradient(135deg,#fde68a,#f59e0b)" }}
    >
      {emoji}
    </div>
  );
}

export function Money({ n, className = "" }: { n: number; className?: string }) {
  const { hidden } = useStore();
  return <span className={className}>{hidden ? "₹••••" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`}</span>;
}

export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!on)} className={`w-11 h-6 rounded-full p-0.5 transition-colors ${on ? "bg-neon-500" : "bg-white/15"}`}>
      <div className={`w-5 h-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
    </button>
  );
}

/** Send a crash to the server, so one on a phone can be read there (app_settings.client_errors). Never throws. */
export function reportClientError(error: unknown, componentStack = "", where = "") {
  try {
    const e = error as { message?: string; stack?: string } | null;
    const body = JSON.stringify({
      message: e?.message ?? String(error), stack: `${e?.stack ?? ""}\n${componentStack}`.slice(0, 4000),
      route: (typeof location !== "undefined" ? location.pathname + location.hash : "") + (where ? ` [${where}]` : ""), build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
    });
    let token = "";
    try {
      for (const k of ["gamehub-player-auth", "gamehub-staff-auth"]) {
        const raw = localStorage.getItem(k);
        const t = raw ? (JSON.parse(raw) as { access_token?: string }).access_token : undefined;
        if (t) { token = t; break; }
      }
    } catch { token = ""; }
    fetch("/api/client-error", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body, keepalive: true }).catch(() => {});
  } catch { /* reporting must never throw */ }
}

/** What a crashed screen shows instead of a blank page. */
export function CrashScreen({ note, full = true }: { note?: string; full?: boolean }) {
  return (
    <div className={`${full ? "min-h-dvh" : "py-24"} grid place-items-center px-8 text-center`}>
      <div>
        <div className="text-lg font-semibold">Something went wrong</div>
        <div className="text-sm text-[var(--ink-soft)] mt-1">{note ?? "If you were at a table, you'll be seated again when you come back."}</div>
        <button onClick={() => location.reload()} className="btn-green pill px-6 py-2.5 mt-5 text-sm">Reload</button>
      </div>
    </div>
  );
}

/**
 * Keeps one broken screen from blanking the whole app; the player can reload and rejoin their table.
 * `where` names the screen in the crash report (the URL is always "/"); `note` / `inline` are for the admin console.
 */
export class ScreenBoundary extends Component<{ children: React.ReactNode; where?: string; note?: string; inline?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Screen crashed", error);
    reportClientError(error, info.componentStack ?? "", this.props.where);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <CrashScreen note={this.props.note} full={!this.props.inline} />;
  }
}

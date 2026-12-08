"use client";

import { SupportCard } from "./SupportCard";
import { AlertsBadge, AlertsView } from "./AlertsView";
import { keepOnline, recordLogin } from "../lib/loginEvent";
import { useAutoUpdate } from "../lib/autoUpdate";
import { claimSession, ensureSessionTag, useSingleSession } from "../lib/singleSession";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Ban, BarChart3, Bell, Bot as BotIcon, Briefcase, Check, ChevronDown, Copy, Eye, FileText, Gauge, Pencil, Percent, QrCode, RefreshCw, ChevronRight, ClipboardList, Coins, Crown, Gamepad2, History, KeyRound, LayoutDashboard, Lock, LogOut, Menu, MessageCircle, Network, RotateCcw, Search, ShieldAlert, ShieldCheck, Sliders, Snowflake, Sparkles, Settings, Trash2, TrendingUp, Trophy, UserCheck, UserPlus, Users, Wallet, X, Activity,
} from "lucide-react";
import { GAMES, type GameId } from "../lib/data";
import { GameIcon } from "../components/GameArt";
import { BOT_AVATARS, randomBal, randomName, useBotConfig, type BotProfile } from "../lib/botpool";
import { CREATES, ROLE_LABEL, coins, createAccount, downline, fmtPhone, ownerOptions, setStatus, transferCoins, updateAccount, useAccounts, type Account, type Role } from "../lib/hierarchy";
import { JiliAdmin } from "./JiliAdmin";
import { staffEmail } from "../lib/loginEmail";
import { apiFetch, errText, supabase } from "../lib/supabase";
import { ScreenBoundary } from "../components/ui";
import { AgentPaymentView } from "./AgentPaymentView";
import { PaymentRequestsBadge, PaymentRequestsView } from "./PaymentRequestsView";
import { OutcomeControlView } from "./OutcomeControlView";
import { UserDetailsModal } from "./UserDetailsModal";
import { ReportsView, type ReportSubTab } from "./ReportsView";
import { RtpView, RTP } from "./RtpView";
import { GameAccessPicker, loadGameAccess, saveGameAccess } from "./GameAccess";
import { ChangePasswordModal, ForceChangePasswordModal, ResetSubordinatePasswordModal } from "../components/ChangePasswordModal";
import {
  type AdminCtx,
  type AdminPermissionsConfig,
  type AdminSection,
  type NavGroup,
  resolvePermissions,
} from "./adminTypes";
import { AdminDashboard } from "./AdminDashboard";
import { BalanceAdjustmentsView, WalletTransactionsView } from "./WalletViews";
import { CommissionView } from "./CommissionView";
import {
  GameManagementView,
  GameSettingsView,
  LiveGamesView,
  PermissionsView,
  PrivateTablesPageView,
  SystemSettingsView,
} from "./SecurityAndSettingsViews";

// Admin console, backed by Supabase. Super Admin creates admins, agents and players and is the only account
// that can create coins; Admin creates agents and players; Agent creates players. Everyone sees only their own
// downline (row-level security) and every change is written to the audit log by the database.

type Section = AdminSection;

interface NavItem {
  id: AdminSection;
  group: NavGroup;
  label: string;
  icon: React.ReactNode;
  roles: Role[];
}

const NAV_GROUPS: NavGroup[] = ["MAIN", "WALLET", "GAMES", "REPORTS", "SECURITY", "SETTINGS"];

export default function AdminApp() {
  const { me, accounts, reload } = useAccounts();
  const [sec, setSec] = useState<AdminSection>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [permCfg, setPermCfg] = useState<AdminPermissionsConfig | null>(null);
  const [detailsForGlobal, setDetailsForGlobal] = useState<Account | null>(null);
  const [forceChangePw, setForceChangePw] = useState(false);
  const [changeMyPwOpen, setChangeMyPwOpen] = useState(false);
  useAutoUpdate(false);

  useEffect(() => {
    if (me?.mustChangePassword) {
      setForceChangePw(true);
    }
  }, [me?.mustChangePassword]);

  useEffect(() => {
    if (!me || me.role === "player") return;
    apiFetch("/api/admin-settings")
      .then((r) => r.json())
      .then((d) => {
        if (d?.permissions) setPermCfg(d.permissions);
      })
      .catch(() => {});
  }, [me?.id, me?.role]);

  // Record this console session's IP for the same-IP alerts.
  useEffect(() => {
    if (me?.id && me.role !== "player") { recordLogin(); ensureSessionTag("staff"); }
  }, [me?.id, me?.role]);
  useEffect(() => (me?.id && me.role !== "player" ? keepOnline() : undefined), [me?.id, me?.role]);
  // One device per account: signed in elsewhere → this console signs out.
  useSingleSession("staff", !!me && me.role !== "player", () => supabase().auth.signOut({ scope: "local" })); // this device only

  if (me === undefined) return <div className="min-h-screen bg-[#060b1d]" />;
  if (!me || me.role === "player" || me.status !== "Active") return <AdminLogin blocked={me ? (me.role === "player" ? "player" : "frozen") : null} />;

  const permissions = resolvePermissions(me, permCfg);

  const all: NavItem[] = [
    // MAIN
    { id: "dashboard", group: "MAIN", label: "Dashboard", icon: <LayoutDashboard size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "players", group: "MAIN", label: "Players", icon: <Users size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "staff", group: "MAIN", label: "Admin & Agents", icon: <Briefcase size={17} />, roles: ["superadmin", "admin"] },

    // WALLET
    { id: "deposits", group: "WALLET", label: "Deposits", icon: <ArrowDownLeft size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "withdrawals", group: "WALLET", label: "Withdrawals", icon: <ArrowUpRight size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "wallet_txns", group: "WALLET", label: "Wallet Transactions", icon: <Wallet size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "balance_adjustments", group: "WALLET", label: "Balance Adjustments", icon: <ArrowLeftRight size={17} />, roles: ["superadmin", "admin", "agent"] },

    // GAMES
    { id: "game_management", group: "GAMES", label: "Game Management", icon: <Gamepad2 size={17} />, roles: ["superadmin"] },
    { id: "live_games", group: "GAMES", label: "Live Games", icon: <Activity size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "game_history", group: "GAMES", label: "Game History", icon: <History size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "current_bets", group: "GAMES", label: "Current Bets", icon: <Coins size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "private_tables", group: "GAMES", label: "Private Tables", icon: <Trophy size={17} />, roles: ["superadmin", "admin", "agent"] },

    // REPORTS
    { id: "report_statement", group: "REPORTS", label: "Account Statement", icon: <FileText size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "report_pl", group: "REPORTS", label: "Profit & Loss", icon: <TrendingUp size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "report_player_wl", group: "REPORTS", label: "Player Win/Loss", icon: <UserCheck size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "report_turnover", group: "REPORTS", label: "Turnover", icon: <BarChart3 size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "report_commission", group: "REPORTS", label: "Commission Statement", icon: <Percent size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "report_agent", group: "REPORTS", label: "Agent Reports", icon: <Briefcase size={17} />, roles: ["superadmin", "admin"] },
    { id: "report_game", group: "REPORTS", label: "Game Reports", icon: <Gamepad2 size={17} />, roles: ["superadmin", "admin", "agent"] },

    // SECURITY
    { id: "sec_restrictions", group: "SECURITY", label: "Account Restrictions", icon: <Lock size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "sec_logins", group: "SECURITY", label: "Login History", icon: <ShieldCheck size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "sec_audit", group: "SECURITY", label: "Admin Activity Logs", icon: <ClipboardList size={17} />, roles: ["superadmin", "admin", "agent"] },
    { id: "sec_alerts", group: "SECURITY", label: "Risk Alerts", icon: <ShieldAlert size={17} />, roles: ["superadmin", "admin", "agent"] },

    // SETTINGS
    { id: "set_games", group: "SETTINGS", label: "Game Settings", icon: <Sliders size={17} />, roles: ["superadmin"] },
    { id: "set_commission", group: "SETTINGS", label: "Commission Settings", icon: <Percent size={17} />, roles: ["superadmin", "admin"] },
    { id: "set_permissions", group: "SETTINGS", label: "Permissions", icon: <KeyRound size={17} />, roles: ["superadmin"] },
    { id: "set_system", group: "SETTINGS", label: "System Settings", icon: <Settings size={17} />, roles: ["superadmin", "admin", "agent"] },
  ];

  const nav = all.filter((n) => n.roles.includes(me.role));
  const logout = () => supabase().auth.signOut();
  const ctx: Ctx = { me, accounts, reload };
  const adminCtx: AdminCtx = {
    me,
    accounts,
    reload,
    go: (s) => {
      setSec(s);
      setMobileMenuOpen(false);
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    },
    permissions,
    onOpenDetails: (u) => setDetailsForGlobal(u),
  };

  const renderBadge = (id: AdminSection) => {
    if (id === "sec_alerts") return <AlertsBadge me={me} />;
    if (id === "deposits") return <PaymentRequestsBadge type="deposit" />;
    if (id === "withdrawals") return <PaymentRequestsBadge type="withdraw" />;
    return null;
  };

  const renderNavGroups = (onPick?: () => void) => (
    <div className="space-y-5">
      {NAV_GROUPS.map((grp) => {
        const items = nav.filter((n) => n.group === grp);
        if (items.length === 0) return null;
        return (
          <div key={grp}>
            <div className="px-3 mb-1.5 text-[11px] font-bold tracking-wider uppercase text-blue-300/60">
              {grp}
            </div>
            <div className="space-y-0.5">
              {items.map((n) => {
                const active = sec === n.id;
                return (
                  <button
                    key={n.id}
                    onClick={() => {
                      setSec(n.id);
                      onPick?.();
                      if (typeof window !== "undefined") window.scrollTo({ top: 0 });
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] transition ${
                      active
                        ? "bg-blue-600/25 text-white font-semibold border border-blue-400/35 shadow-sm"
                        : "text-slate-300/80 hover:text-white hover:bg-white/[0.05] border border-transparent"
                    }`}
                  >
                    <span className={active ? "text-blue-400" : "text-slate-400"}>{n.icon}</span>
                    <span className="truncate flex-1 text-left">{n.label}</span>
                    {renderBadge(n.id)}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#060b1d] text-white">
      {/* Fixed Desktop Sidebar — independent scroll, main content uses native window scroll */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-72 flex-col border-r border-blue-400/15 bg-[#0a1026] z-30">
        <div className="p-4 border-b border-blue-400/10 shrink-0">
          <Brand role={me.role} />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {renderNavGroups()}
        </nav>

        <div className="p-3 border-t border-blue-400/10 bg-[#080d20] shrink-0 space-y-1.5">
          <div className="rounded-xl bg-[#0e1738] border border-blue-400/15 px-3 py-2.5">
            <div className="text-sm font-semibold text-white truncate">{me.name}</div>
            <div className="text-[11px] text-slate-400">{ROLE_LABEL[me.role]} • {me.code}</div>
            <div className="text-xs font-semibold text-emerald-400 mt-1">
              {me.role === "superadmin" ? "Super Admin Wallet" : coins(me.coins)}
            </div>
          </div>
          <button
            onClick={() => setChangeMyPwOpen(true)}
            className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/5 rounded-xl transition w-full"
          >
            <KeyRound size={15} /> Change Password
          </button>
          <button
            onClick={logout}
            className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-300/85 hover:text-rose-200 hover:bg-rose-500/10 rounded-xl transition w-full"
          >
            <LogOut size={15} /> Logout
          </button>
        </div>
      </aside>

      {/* Mobile Header + Slide-over Navigation Drawer */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#0a1026]/95 backdrop-blur border-b border-blue-400/15 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="p-2 rounded-xl bg-blue-500/15 text-blue-200 border border-blue-400/25 shrink-0"
          >
            <Menu size={20} />
          </button>
          <Brand role={me.role} />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setChangeMyPwOpen(true)}
            className="p-2 rounded-xl bg-white/5 text-slate-300 hover:text-white"
            title="Change Password"
          >
            <KeyRound size={18} />
          </button>
          <button
            onClick={logout}
            aria-label="Logout"
            className="p-2 rounded-xl bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-[#0a1026] border-r border-blue-400/20 flex flex-col h-full z-10">
            <div className="p-4 border-b border-blue-400/15 flex items-center justify-between">
              <Brand role={me.role} />
              <button onClick={() => setMobileMenuOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">
              {renderNavGroups(() => setMobileMenuOpen(false))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area — natural document flow, zero nested scrollbars */}
      <main className="lg:pl-72 min-w-0">
        <div className="p-4 sm:p-6 lg:p-8 pb-20 max-w-7xl mx-auto">
          <ScreenBoundary key={sec} where={`admin:${sec}`} note="This section hit an error. Reload, or open another section." inline>
            {/* MAIN */}
            {sec === "dashboard" && <AdminDashboard {...adminCtx} />}
            {sec === "players" && <AccountsView key="player" role="player" {...ctx} />}
            {sec === "staff" && <StaffHubView {...ctx} />}

            {/* WALLET */}
            {sec === "deposits" && <PaymentRequestsView me={me} onReload={reload} initialFilter="deposit" />}
            {sec === "withdrawals" && <PaymentRequestsView me={me} onReload={reload} initialFilter="withdraw" />}
            {sec === "wallet_txns" && <WalletTransactionsView {...adminCtx} />}
            {sec === "balance_adjustments" && <BalanceAdjustmentsView {...adminCtx} />}

            {/* GAMES */}
            {sec === "game_management" && <GameManagementView {...adminCtx} configSlot={<ConfigView />} />}
            {sec === "live_games" && <LiveGamesView {...adminCtx} botsSlot={<BotsView />} />}
            {sec === "game_history" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="live_casino_result" hideTabs titleOverride="Game History & Results" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "current_bets" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="current_bets" hideTabs titleOverride="Current Bets" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "private_tables" && <PrivateTablesPageView />}

            {/* REPORTS */}
            {sec === "report_statement" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="account_statement" hideTabs titleOverride="Account Statement" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "report_pl" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="total_profit_loss" hideTabs titleOverride="Profit & Loss" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "report_player_wl" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="user_win_loss" hideTabs titleOverride="Player Win / Loss" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "report_turnover" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="turnover" hideTabs titleOverride="Turnover Report" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "report_commission" && <CommissionView {...adminCtx} mode="statement" />}
            {sec === "report_agent" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="party_win_loss" hideTabs titleOverride="Agent Reports" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "report_game" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="sportbook_report" hideTabs titleOverride="Game Reports" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}

            {/* SECURITY */}
            {sec === "sec_restrictions" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="general_lock" hideTabs titleOverride="Account Restrictions" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "sec_logins" && (
              <ReportsView me={me} accounts={accounts} reload={reload} initialTab="user_auth" hideTabs titleOverride="Login History" onOpenDetails={(u) => setDetailsForGlobal(u)} />
            )}
            {sec === "sec_audit" && <AuditView {...ctx} />}
            {sec === "sec_alerts" && <AlertsView me={me} />}

            {/* SETTINGS */}
            {sec === "set_games" && <GameSettingsView {...adminCtx} configSlot={<ConfigView />} />}
            {sec === "set_commission" && <CommissionView {...adminCtx} mode="settings" />}
            {sec === "set_permissions" && <PermissionsView {...adminCtx} onPermissionsSaved={(c) => setPermCfg(c)} />}
            {sec === "set_system" && <SystemSettingsView {...adminCtx} />}
          </ScreenBoundary>
        </div>
      </main>

      {detailsForGlobal && (
        <UserDetailsModal
          target={detailsForGlobal}
          me={me}
          onClose={() => setDetailsForGlobal(null)}
          onReload={reload}
        />
      )}

      {forceChangePw && (
        <ForceChangePasswordModal
          onDone={async () => {
            setForceChangePw(false);
            await reload();
          }}
        />
      )}

      {changeMyPwOpen && (
        <ChangePasswordModal onClose={() => setChangeMyPwOpen(false)} />
      )}
    </div>
  );
}

export interface Ctx { me: Account; accounts: Account[]; reload: () => Promise<void> }

function Brand({ role }: { role?: Role }) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-9 h-9 rounded-xl grid place-items-center text-lg" style={{ background: "linear-gradient(135deg,#fde68a,#f59e0b)" }}>♠</div>
      <div><div className="font-bold leading-none">Khelo<span className="gold-text">baazi</span></div><div className="text-[10px] text-white/50">{role ? `${ROLE_LABEL[role]} Console` : "Admin Console"}</div></div>
    </div>
  );
}

function AdminLogin({ blocked }: { blocked: "player" | "frozen" | null }) {
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!blocked) return;
    setErr(blocked === "player" ? "Player accounts sign in on the player app." : "This account is frozen. Contact the account that created it.");
    supabase().auth.signOut();
  }, [blocked]);
  const submit = async () => {
    if (!user.trim() || !pw) return setErr("Enter your username and password");
    setBusy(true);
    const { error } = await supabase().auth.signInWithPassword({ email: staffEmail(user), password: pw });
    if (!error) await claimSession("staff");
    setBusy(false);
    if (error) setErr(/invalid/i.test(error.message) ? "Wrong username or password" : error.message);
  };
  return (
    <div className="min-h-dvh grid place-items-center bg-[#070b22] px-4">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="w-full max-w-sm card p-6">
        <Brand />
        <div className="text-xl font-semibold mt-6">Sign in</div>
        <div className="text-xs text-white/50 mt-1">Super Admin, Admin and Agent accounts • all actions are audited</div>
        <input value={user} onChange={(e) => { setUser(e.target.value); setErr(""); }} placeholder="Username" autoComplete="username" autoCapitalize="none" className="w-full mt-5 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm outline-none" />
        <input type="password" value={pw} onChange={(e) => { setPw(e.target.value); setErr(""); }} placeholder="Password" autoComplete="current-password" className="w-full mt-3 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm outline-none" />
        {err && <div className="text-xs text-rose-300 mt-3">{err}</div>}
        <button type="submit" disabled={busy} className="btn-green w-full py-3 rounded-xl mt-5">{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );
}

function Title({ t, s, right }: { t: string; s?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div><h1 className="text-2xl font-semibold">{t}</h1>{s && <p className="text-sm text-white/50 mt-0.5">{s}</p>}</div>
      {right}
    </div>
  );
}

function Pill({ tone, children }: { tone: "green" | "amber" | "red" | "gray"; children: React.ReactNode }) {
  const c = { green: "bg-neon-400/15 text-neon-400", amber: "bg-amber-400/15 text-amber-300", red: "bg-rose-500/15 text-rose-300", gray: "bg-white/10 text-white/70" }[tone];
  return <span className={`pill px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${c}`}>{children}</span>;
}

const STATES = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Punjab", "Gujarat", "Kerala", "Uttar Pradesh", "West Bengal", "Rajasthan", "Madhya Pradesh", "Bihar", "Haryana", "Goa", "Telangana", "Andhra Pradesh", "Odisha", "Assam"];

/** Accounts visible to `me` (row-level security already limits the list to its downline). */
const scopeOf = (accounts: Account[], me: Account) => accounts.filter((a) => a.id !== me.id);

function StaffHubView(ctx: Ctx) {
  const [tab, setTab] = useState<"admins" | "agents" | "network">(ctx.me.role === "superadmin" ? "admins" : "agents");
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-blue-400/15">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">Admin &amp; Agents</h1>
          <p className="text-sm text-slate-300/75 mt-1">Create accounts, assign games, manage balances, and inspect your downline tree.</p>
        </div>
        <div className="flex gap-1.5 bg-[#0d1533] p-1 rounded-xl border border-blue-400/20">
          {ctx.me.role === "superadmin" && (
            <button
              onClick={() => setTab("admins")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${tab === "admins" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"}`}
            >
              <Crown size={14} /> Admins
            </button>
          )}
          <button
            onClick={() => setTab("agents")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${tab === "agents" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"}`}
          >
            <Briefcase size={14} /> Agents
          </button>
          <button
            onClick={() => setTab("network")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${tab === "network" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"}`}
          >
            <Network size={14} /> Network Tree
          </button>
        </div>
      </div>

      {tab === "admins" && ctx.me.role === "superadmin" && <AccountsView key="admin" role="admin" {...ctx} />}
      {tab === "agents" && <AccountsView key="agent" role="agent" {...ctx} />}
      {tab === "network" && <NetworkView {...ctx} />}
    </div>
  );
}

/** Seen in the last 2.5 minutes = online (the apps check in every minute, migration 100). */
const ONLINE_MS = 150_000;
/** Last time each account had the app open, by id; refreshed every 30 seconds. */
function usePresence() {
  const [seen, setSeen] = useState<Map<string, number>>(new Map());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data } = await supabase().from("presence").select("user_id,last_seen");
      if (!active || !data) return;
      setSeen(new Map(data.map((r: { user_id: string; last_seen: string }) => [r.user_id, Date.parse(r.last_seen)])));
      setNow(Date.now());
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { active = false; clearInterval(t); };
  }, []);
  const online = (id: string) => (seen.get(id) ?? 0) > now - ONLINE_MS;
  return { seen, online };
}
const lastOnline = (t: number | undefined) =>
  t ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Never";

/** Lifetime game P&L per account id from /api/pl (migration 059). */
function usePl() {
  const [data, setData] = useState<Record<string, number> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      const { data: s } = await supabase().auth.getSession();
      const r = await fetch("/api/pl", { headers: { Authorization: `Bearer ${s.session?.access_token ?? ""}` } }).catch(() => null);
      const j = await r?.json().catch(() => null);
      if (!active) return;
      if (!r?.ok) setErr(j?.error ?? "Could not load P&L");
      else setData(j.pl ?? {});
    })();
    return () => { active = false; };
  }, []);
  return { data, err };
}

function AccountsView({ role, me, accounts, reload }: Ctx & { role: Role }) {
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [coinsFor, setCoinsFor] = useState<{ u: Account; dir: "give" | "take" } | null>(null);
  const [limitFor, setLimitFor] = useState<Account | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [resetPwFor, setResetPwFor] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [freezeFor, setFreezeFor] = useState<Account | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<Account | null>(null);
  const [detailsFor, setDetailsFor] = useState<Account | null>(null);
  const [err, setErr] = useState("");
  const pl = usePl();
  const presence = usePresence();
  const [show, setShow] = useState<"all" | "online" | "offline">("all");
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rows = scopeOf(accounts, me).filter((a) => a.role === role);
  const onlineCount = rows.filter((u) => presence.online(u.id)).length;
  const list = rows
    .filter((u) => (u.name + u.code + (u.phone ?? "") + (u.username ?? "")).toLowerCase().includes(q.toLowerCase()))
    .filter((u) => show === "all" || presence.online(u.id) === (show === "online"))
    .sort((a, b) => (show === "all" ? 0 : (presence.seen.get(b.id) ?? 0) - (presence.seen.get(a.id) ?? 0)));
  const canCreate = CREATES[me.role].includes(role);
  const owner = (u: Account) => {
    const p = byId.get(u.parentId ?? "");
    return p ? <><div>{p.id === me.id ? "You" : p.name}</div><div className="text-[11px] text-white/50">{ROLE_LABEL[p.role]}</div></> : "—";
  };
  const plural = { admin: "Admins", agent: "Agents", player: "Players", superadmin: "Super Admins" }[role];
  const sub = {
    admin: "Admins can create agents and players",
    agent: "Agents can create players",
    player: me.role === "agent" ? "Players you created" : "Players across your network",
    superadmin: "",
  }[role];
  const head = role === "player"
    ? ["Player", "Online", "Phone", "Created by", "State", "Coins", "Status", "P&L", ""]
    : ["Name", "Online", "Username", "Phone", "Reports to", role === "admin" ? "Agents" : "Players", "Coins", "Status", "P&L", ""];
  // Player: their own win (+) / loss (−). Admin / agent: their side of their players' games — profit when the
  // players under them lose.
  const plOf = (u: Account) => {
    if (!pl.data) return null;
    if (u.role === "player") return pl.data[u.id] ?? 0;
    return -downline(accounts, u.id).reduce((t, a) => t + (a.role === "player" ? pl.data![a.id] ?? 0 : 0), 0);
  };

  return (
    <>
      <Title t={plural} s={`${rows.length} ${plural.toLowerCase()} • ${sub}`} right={canCreate && (
        <button onClick={() => setCreating(true)} className="btn-green rounded-xl px-3.5 py-2 text-sm flex items-center gap-1.5 whitespace-nowrap"><UserPlus size={16} />New {ROLE_LABEL[role]}</button>
      )} />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {([["all", `All ${rows.length}`], ["online", `Online ${onlineCount}`], ["offline", `Offline ${rows.length - onlineCount}`]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setShow(id)} className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition inline-flex items-center gap-1.5 ${show === id ? "bg-white/10 border-white/25 text-white" : "border-white/10 text-white/55 hover:text-white"}`}>
            {id !== "all" && <span className={`w-2 h-2 rounded-full ${id === "online" ? "bg-emerald-400" : "bg-white/30"}`} />}{label}
          </button>
        ))}
      </div>
      <div className="card flex items-center gap-2 px-4 py-2.5 mb-4"><Search size={16} className="text-white/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, ID or phone" className="bg-transparent outline-none text-sm flex-1" /></div>
      {err && <div className="text-xs text-rose-300 mb-3">{err}</div>}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm min-w-[820px]">
          <thead><tr className="text-left text-[11px] text-white/50 border-b border-white/5">{head.map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition">
                <td className="px-4 py-3 cursor-pointer group" onClick={() => setDetailsFor(u)} title="Click to view full details card">
                  <div className="font-medium group-hover:text-neon-400 flex items-center gap-1.5 transition">
                    {u.name}
                    <span className="text-[10px] text-sky-300 bg-sky-500/15 border border-sky-500/25 rounded px-1.5 py-0.5 opacity-60 group-hover:opacity-100 transition">Card</span>
                  </div>
                  <div className="text-[11px] text-white/50">{role === "player" && u.username ? `@${u.username} • ` : ""}{u.code} • {u.created}</div>
                  {/* On a phone the Coins column is off to the right — show the balance under the name too. */}
                  <div className="md:hidden text-xs font-semibold tabular-nums text-gold-300 mt-0.5">{coins(u.coins)}</div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {presence.online(u.id)
                    ? <span className="inline-flex items-center gap-1.5 text-emerald-400 text-xs font-semibold"><span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />Online</span>
                    : <>
                        <span className="inline-flex items-center gap-1.5 text-white/50 text-xs font-semibold"><span className="w-2 h-2 rounded-full bg-white/30" />Offline</span>
                        <div className="text-[11px] text-white/40 mt-0.5">Last online: {lastOnline(presence.seen.get(u.id))}</div>
                      </>}
                </td>
                {role === "player" ? (
                  <>
                    <td className="px-4 py-3 text-white/70 whitespace-nowrap">{fmtPhone(u.phone)}</td>
                    <td className="px-4 py-3 text-white/70">{owner(u)}</td>
                    <td className="px-4 py-3 text-white/70">{u.state ?? "—"}</td>
                  </>
                ) : (
                  <>
                    <td className="px-4 py-3 text-white/70 font-mono cursor-pointer hover:text-sky-300" onClick={() => setDetailsFor(u)}>{u.username}</td>
                    <td className="px-4 py-3 text-white/70 whitespace-nowrap">{fmtPhone(u.phone)}</td>
                    <td className="px-4 py-3 text-white/70">{owner(u)}</td>
                    <td className="px-4 py-3 tabular-nums">{downline(accounts, u.id).filter((a) => a.role === (role === "admin" ? "agent" : "player")).length}</td>
                  </>
                )}
                <td className="px-4 py-3 tabular-nums text-gold-300 whitespace-nowrap">{coins(u.coins)}</td>
                <td className="px-4 py-3"><Pill tone={u.status === "Active" ? "green" : "red"}>{u.status}</Pill></td>
                <td className="px-4 py-3 tabular-nums whitespace-nowrap font-semibold" title={pl.err || (role === "player" ? "Player's own win / loss in games" : "Profit / loss from the players under them")}>
                  {(() => {
                    const v = plOf(u);
                    if (v === null) return <span className="text-white/30 font-normal">{pl.err ? "—" : "…"}</span>;
                    return <span className={v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-white/50"}>{v > 0 ? "+" : v < 0 ? "−" : ""}{Math.abs(Math.round(v)).toLocaleString("en-IN")}</span>;
                  })()}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button
                    onClick={() => setCoinsFor({ u, dir: "give" })}
                    className="w-7 h-7 rounded-lg text-xs font-bold inline-flex items-center justify-center bg-emerald-500 hover:bg-emerald-600 text-white mr-1 shadow-sm transition active:scale-95"
                    title="Deposit Coins (D)"
                  >
                    D
                  </button>
                  <button
                    onClick={() => setCoinsFor({ u, dir: "take" })}
                    className="w-7 h-7 rounded-lg text-xs font-bold inline-flex items-center justify-center bg-rose-500 hover:bg-rose-600 text-white mr-1.5 shadow-sm transition active:scale-95"
                    title="Withdraw Coins (W)"
                  >
                    W
                  </button>
                  <button
                    onClick={() => setDetailsFor(u)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center justify-center bg-sky-500 hover:bg-sky-600 text-white mr-2 shadow-sm transition active:scale-95"
                    title={`More / Details for ${ROLE_LABEL[u.role]}`}
                  >
                    More
                  </button>
                  <button onClick={() => setEditing(u)} className="btn-ghost rounded-lg px-2 py-1.5 text-xs inline-flex items-center gap-1 mr-1.5"><Pencil size={13} />Edit</button>
                  <button
                    onClick={() => setResetPwFor(u)}
                    className="btn-ghost rounded-lg px-2 py-1.5 text-xs inline-flex items-center gap-1 mr-1.5 text-amber-300 hover:text-amber-200"
                    title={`Reset Password for ${ROLE_LABEL[u.role]}`}
                  >
                    <KeyRound size={13} />Pass
                  </button>
                  {u.role === "player" && <button onClick={() => setLimitFor(u)} className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs inline-flex items-center gap-1 ml-2"><Gauge size={13} />{u.dailyLimit ? coins(u.dailyLimit) + "/day" : "Limit"}</button>}
                  {me.role === "superadmin" && (
                    <button
                      onClick={() => setOutcomeFor(u)}
                      className="rounded-lg px-2.5 py-1.5 text-xs inline-flex items-center gap-1 ml-2 text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 transition"
                      title={`Set Win/Loss Command for ${ROLE_LABEL[u.role]}`}
                    >
                      <Sliders size={13} />Outcome
                    </button>
                  )}
                  <button
                    onClick={() => setFreezeFor(u)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs inline-flex items-center gap-1 ml-2 transition ${
                      u.status === "Frozen"
                        ? "text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25"
                        : "btn-ghost"
                    }`}
                    title={`${u.status === "Frozen" ? "Unfreeze" : "Freeze"} ${ROLE_LABEL[u.role]}`}
                  >
                    {u.status === "Frozen" ? <Snowflake size={13} /> : <Ban size={13} />}
                    {u.status === "Frozen" ? "Unfreeze" : "Freeze"}
                  </button>
                  {me.role === "superadmin" && (
                    <button
                      onClick={() => setDeleting(u)}
                      className="rounded-lg px-2.5 py-1.5 text-xs inline-flex items-center gap-1 ml-2 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 transition"
                      title={`Delete ${ROLE_LABEL[u.role]}`}
                    >
                      <Trash2 size={13} />Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={head.length} className="px-4 py-10 text-center text-white/50">No {plural.toLowerCase()} yet{canCreate ? ` — use “New ${ROLE_LABEL[role]}” to add one` : ""}.</td></tr>}
          </tbody>
        </table>
      </div>
      {creating && <CreateModal role={role} me={me} accounts={accounts} reload={reload} onClose={() => setCreating(false)} onShowDetails={(u) => setDetailsFor(u)} />}
      {coinsFor && <CoinsModal target={coinsFor.u} initialDir={coinsFor.dir} me={me} accounts={accounts} reload={reload} onClose={() => setCoinsFor(null)} />}
      {limitFor && <LimitModal target={limitFor} reload={reload} onClose={() => setLimitFor(null)} />}
      {outcomeFor && <PlayerOutcomeModal target={outcomeFor} onClose={() => setOutcomeFor(null)} />}
      {editing && <EditModal target={editing} accounts={accounts} reload={reload} onClose={() => setEditing(null)} />}
      {freezeFor && (
        <FreezeModal
          target={freezeFor}
          accounts={accounts}
          reload={reload}
          onClose={() => setFreezeFor(null)}
        />
      )}
      {resetPwFor && (
        <ResetSubordinatePasswordModal
          target={resetPwFor}
          onClose={() => setResetPwFor(null)}
          onSuccess={reload}
        />
      )}
      {deleting && <DeleteAccountModal target={deleting} me={me} accounts={accounts} reload={reload} onClose={() => setDeleting(null)} />}
      {detailsFor && (
        <UserDetailsModal
          target={detailsFor}
          me={me}
          onClose={() => setDetailsFor(null)}
          onOpenCoins={(u) => { setDetailsFor(null); setCoinsFor({ u, dir: "give" }); }}
          onOpenOutcome={(u) => { setDetailsFor(null); setOutcomeFor(u); }}
          onOpenResetPassword={(u) => { setDetailsFor(null); setResetPwFor(u); }}
          onReload={reload}
        />
      )}
    </>
  );
}

const inputCls = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-neon-400";

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-6 bg-[#0d1335]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">{title}</div>
          <button onClick={onClose} className="text-white/50" aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function DeleteAccountModal({
  target,
  me,
  accounts,
  reload,
  onClose,
}: {
  target: Account;
  me: Account;
  accounts: Account[];
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const children = accounts.filter((a) => a.parentId === target.id);
  const isStaff = target.role !== "player";

  const confirmDelete = async () => {
    setBusy(true);
    setErr("");
    try {
      const res = await apiFetch(`/api/accounts?id=${target.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete account");

      await reload();
      onClose();
    } catch (e: unknown) {
      setErr(errText(e));
      setBusy(false);
    }
  };

  return (
    <Modal title={`Delete ${ROLE_LABEL[target.role]}`} onClose={onClose}>
      <div className="space-y-4 pt-3 text-sm">
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-start gap-3 text-rose-300">
          <Trash2 size={20} className="shrink-0 text-rose-400 mt-0.5" />
          <div className="text-xs leading-relaxed space-y-1">
            <div className="font-semibold text-white">Permanently delete {target.name}?</div>
            <div>
              This will remove account code <b className="font-mono text-white">{target.code}</b>, their login credentials, and all account data. This action cannot be undone.
            </div>
          </div>
        </div>

        <div className="card p-3 bg-white/5 border border-white/5 space-y-2 text-xs text-white/70">
          <div className="flex justify-between">
            <span className="text-white/40">Role:</span>
            <span className="font-medium text-white">{ROLE_LABEL[target.role]}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/40">{target.role === "player" ? "Mobile Number" : "Username"}:</span>
            <span className="font-mono text-white">{target.phone || target.username || "—"}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-white/40">Current Coin Balance:</span>
            <span className="font-semibold text-gold-300">{coins(target.coins)}</span>
          </div>
          {isStaff && children.length > 0 && (
            <div className="pt-2 border-t border-white/10 text-amber-300/90 leading-relaxed">
              ⚠️ <b>Downline Notice:</b> This {ROLE_LABEL[target.role].toLowerCase()} has <b>{children.length}</b> {target.role === "admin" ? "agent(s)/player(s)" : "player(s)"} under them. Deleting this account will automatically reassign their downline to your Super Admin account so they are not stranded.
            </div>
          )}
        </div>

        {err && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 p-2.5 rounded-xl">{err}</div>}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button type="button" disabled={busy} onClick={onClose} className="btn-ghost rounded-xl px-4 py-2.5 text-xs font-semibold">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={confirmDelete}
            className="rounded-xl px-4 py-2.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition flex items-center gap-1.5 shadow-lg shadow-rose-900/30 disabled:opacity-50"
          >
            <Trash2 size={14} />
            {busy ? "Deleting…" : `Delete ${ROLE_LABEL[target.role]}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function FreezeModal({
  target,
  accounts,
  reload,
  onClose,
}: {
  target: Account;
  accounts: Account[];
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const isFreezing = target.status !== "Frozen";

  const subs = downline(accounts, target.id);
  const agentCount = subs.filter((a) => a.role === "agent").length;
  const playerCount = subs.filter((a) => a.role === "player").length;

  const handleAction = async (cascade: boolean) => {
    setBusy(true);
    setErr("");
    try {
      await setStatus(target.id, isFreezing ? "Frozen" : "Active", cascade);
      await reload();
      onClose();
    } catch (e) {
      setErr(errText(e));
      setBusy(false);
    }
  };

  return (
    <Modal title={isFreezing ? `Freeze ${ROLE_LABEL[target.role]}` : `Unfreeze ${ROLE_LABEL[target.role]}`} onClose={onClose}>
      <div className="space-y-4 pt-3 text-sm">
        {err && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-300">
            {err}
          </div>
        )}

        {isFreezing ? (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-start gap-3 text-rose-300">
            <Ban size={22} className="shrink-0 text-rose-400 mt-0.5" />
            <div className="text-xs leading-relaxed space-y-1">
              <div className="font-semibold text-white text-sm">
                Freeze {target.name} ({target.code})?
              </div>
              <div>
                {subs.length > 0 ? (
                  <span>
                    Freezing this {ROLE_LABEL[target.role].toLowerCase()} will <b>automatically freeze their entire downline</b> ({subs.length} total: {agentCount > 0 ? `${agentCount} Agent(s), ` : ""}{playerCount} Player(s)). None of them will be able to log in, play, or place bets.
                  </span>
                ) : (
                  <span>
                    This account will be frozen immediately and won&apos;t be able to log in, play, or place bets.
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/25 flex items-start gap-3 text-sky-200">
            <Snowflake size={22} className="shrink-0 text-sky-400 mt-0.5" />
            <div className="text-xs leading-relaxed space-y-1">
              <div className="font-semibold text-white text-sm">
                Unfreeze {target.name} ({target.code})?
              </div>
              <div>
                {subs.length > 0 ? (
                  <span>
                    This {ROLE_LABEL[target.role].toLowerCase()} has <b>{subs.length} downline account(s)</b> ({agentCount > 0 ? `${agentCount} Agent(s), ` : ""}{playerCount} Player(s)). You can unfreeze the entire downline or only this account.
                  </span>
                ) : (
                  <span>
                    This account will be activated and will be able to log in and play again.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Downline breakdown card */}
        {subs.length > 0 && (
          <div className="card p-3 bg-white/5 border border-white/5 space-y-2 text-xs">
            <div className="font-semibold text-white/80">Downline Accounts Affected:</div>
            <div className="grid grid-cols-2 gap-2 mt-1">
              {agentCount > 0 && (
                <div className="p-2.5 rounded-lg bg-white/5 flex items-center justify-between">
                  <span className="text-white/60">Agents under ID:</span>
                  <span className="font-mono font-bold text-white">{agentCount}</span>
                </div>
              )}
              <div className="p-2.5 rounded-lg bg-white/5 flex items-center justify-between">
                <span className="text-white/60">Players under ID:</span>
                <span className="font-mono font-bold text-white">{playerCount}</span>
              </div>
            </div>
            <div className="text-[11px] text-white/50 pt-1">
              Total downline accounts linked to this ID: <b className="text-white">{subs.length}</b>
            </div>
          </div>
        )}

        <div className="space-y-2 pt-2">
          {isFreezing ? (
            <button
              onClick={() => handleAction(true)}
              disabled={busy}
              className="w-full py-2.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/30 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Ban size={15} />
              {busy ? "Freezing accounts…" : subs.length > 0 ? `Freeze Account & All ${subs.length} Downline Accounts` : "Freeze Account"}
            </button>
          ) : (
            <>
              {subs.length > 0 && (
                <button
                  onClick={() => handleAction(true)}
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30 transition flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Snowflake size={15} />
                  {busy ? "Unfreezing…" : `Unfreeze Account & All ${subs.length} Downline Accounts`}
                </button>
              )}
              <button
                onClick={() => handleAction(subs.length === 0)}
                disabled={busy}
                className={`w-full py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 disabled:opacity-50 ${
                  subs.length > 0
                    ? "bg-white/10 hover:bg-white/20 text-white border border-white/10"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30"
                }`}
              >
                <Snowflake size={15} />
                {busy ? "Unfreezing…" : subs.length > 0 ? "Unfreeze Only This Account (Keep Downline Frozen)" : "Unfreeze Account"}
              </button>
            </>
          )}

          <button
            onClick={onClose}
            disabled={busy}
            className="w-full py-2 rounded-xl text-xs text-white/50 hover:text-white transition"
          >
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}

function PlayerOutcomeModal({ target, onClose }: { target: Account; onClose: () => void }) {
  const [mode, setMode] = useState<"fair" | "force_win" | "force_loss">("fair");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const isStaff = target.role === "admin" || target.role === "agent";
  const roleKey = target.role === "admin" ? "admins" : target.role === "agent" ? "agents" : "players";

  useEffect(() => {
    supabase().auth.getSession().then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) { setLoading(false); return; }
      fetch("/api/outcome-control", { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => r.json())
        .then((json) => {
          if (json.outcome_control?.[roleKey]?.[target.id]) {
            setMode(json.outcome_control[roleKey][target.id]);
          } else if (json.outcome_control?.players?.[target.id]) {
            setMode(json.outcome_control.players[target.id]);
          }
        })
        .catch(() => { })
        .finally(() => setLoading(false));
    });
  }, [target.id, roleKey]);

  const save = async (newMode: "fair" | "force_win" | "force_loss") => {
    setSaving(true);
    setMsg("");
    try {
      const body = newMode === "fair"
        ? { clear_account_id: target.id, target_role: roleKey }
        : { account_id: target.id, account_mode: newMode, target_role: roleKey };
      const res = await apiFetch("/api/outcome-control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update outcome");
      setMode(newMode);
      setMsg(isStaff ? `Saved! Applied to all downline players under this ${ROLE_LABEL[target.role]}.` : "Saved! Applied to all games for this player.");
      setTimeout(onClose, 1000);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Outcome Command • ${ROLE_LABEL[target.role]} ${target.name}`} onClose={onClose}>
      <div className="space-y-4 pt-3 text-sm">
        <div className="text-xs text-white/60">
          Target outcome command for <span className="text-white font-medium">{target.name}</span> ({target.code}) • <span className="text-amber-300 font-medium">{ROLE_LABEL[target.role]}</span>:
          {isStaff && (
            <p className="mt-1 text-sky-300/80">
              💡 Setting Win / Loss for this {ROLE_LABEL[target.role]} will automatically command all players in their downline tree.
            </p>
          )}
        </div>
        {loading ? (
          <div className="text-xs text-white/50 py-4 text-center">Loading…</div>
        ) : (
          <div className="space-y-2">
            <button
              onClick={() => save("force_loss")}
              disabled={saving}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${mode === "force_loss" ? "bg-rose-500/20 border-rose-500 text-rose-300" : "bg-white/5 border-white/10 hover:bg-rose-500/10 text-white/80"
                }`}
            >
              <div>
                <div className="font-bold text-sm">🔴 {isStaff ? "Force Downline Loss (All Players Lose)" : "Force Player Loss (Always Loses)"}</div>
                <div className="text-xs text-white/50 mt-0.5">
                  {isStaff ? `House wins against all players under this ${ROLE_LABEL[target.role]}` : "House wins against this player on every game"}
                </div>
              </div>
              {mode === "force_loss" && <span className="text-xs font-bold text-rose-400">Active</span>}
            </button>

            <button
              onClick={() => save("fair")}
              disabled={saving}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${mode === "fair" ? "bg-blue-500/20 border-blue-400 text-blue-300" : "bg-white/5 border-white/10 hover:bg-blue-500/10 text-white/80"
                }`}
            >
              <div>
                <div className="font-bold text-sm">⚖️ Normal / Fair (Follows Game Rules)</div>
                <div className="text-xs text-white/50 mt-0.5">
                  {isStaff ? "Downline players follow general game/system settings" : "Player plays according to general game settings"}
                </div>
              </div>
              {mode === "fair" && <span className="text-xs font-bold text-blue-300">Active</span>}
            </button>

            <button
              onClick={() => save("force_win")}
              disabled={saving}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${mode === "force_win" ? "bg-emerald-500/20 border-emerald-500 text-emerald-300" : "bg-white/5 border-white/10 hover:bg-emerald-500/10 text-white/80"
                }`}
            >
              <div>
                <div className="font-bold text-sm">🟢 {isStaff ? "Force Downline Win (All Players Win)" : "Force Player Win (Always Wins)"}</div>
                <div className="text-xs text-white/50 mt-0.5">
                  {isStaff ? `All players under this ${ROLE_LABEL[target.role]} receive winning bets and outcomes` : "Player receives winning bets and lucky cards"}
                </div>
              </div>
              {mode === "force_win" && <span className="text-xs font-bold text-emerald-400">Active</span>}
            </button>
          </div>
        )}
        {msg && <div className={`text-xs ${msg.startsWith("Saved") ? "text-neon-400" : "text-rose-300"}`}>{msg}</div>}
      </div>
    </Modal>
  );
}

/** Edit name / mobile / username or state, and optionally set a new password. Changing a player's mobile number or a
 *  staff username changes what they sign in with — the form says so. */
function EditModal({ target, accounts, reload, onClose }: { target: Account; accounts: Account[]; reload: () => Promise<void>; onClose: () => void }) {
  const staff = target.role !== "player";
  const [f, setF] = useState({ name: target.name, phone: target.phone ?? "", username: target.username ?? "", state: target.state ?? "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(""); };
  const owner = accounts.find((a) => a.id === target.parentId);
  const usernameChanged = f.username.trim().toLowerCase() !== (target.username ?? "");
  // A player's login is their mobile number when they have one, otherwise their username.
  const loginChanged = staff ? usernameChanged : f.phone !== (target.phone ?? "") || (!f.phone && usernameChanged);
  const dirty = f.name.trim() !== target.name || f.phone !== (target.phone ?? "") || f.username.trim().toLowerCase() !== (target.username ?? "") || f.state !== (target.state ?? "") || f.password !== "";

  const submit = async () => {
    if (!f.name.trim()) return setErr("Enter a name");
    if (f.phone && !/^\d{10}$/.test(f.phone)) return setErr("Enter a 10-digit mobile number");
    if (!staff && !f.phone && !f.username.trim()) return setErr("Players need a username or a mobile number to sign in");
    if ((staff || f.username.trim()) && !/^[a-z0-9._]{3,}$/i.test(f.username.trim())) return setErr("Username: at least 3 letters, numbers, dots or underscores");
    if (f.password && f.password.length < 6) return setErr("Password must be at least 6 characters");
    setBusy(true);
    try {
      await updateAccount({ id: target.id, name: f.name.trim(), phone: f.phone, username: f.username.trim().toLowerCase(), state: staff ? undefined : f.state, password: f.password || undefined });
      await reload();
      setSaved(true);
    } catch (e) {
      setErr(errText(e));
    }
    setBusy(false);
  };

  return (
    <Modal title={saved ? "Changes saved" : `Edit ${ROLE_LABEL[target.role]}`} onClose={onClose}>
      {saved ? (
        <>
          <div className="mt-4 rounded-xl bg-neon-400/10 border border-neon-400/20 p-4 text-sm space-y-1.5">
            <div className="flex justify-between"><span className="text-white/60">ID</span><b>{target.code}</b></div>
            <div className="flex justify-between"><span className="text-white/60">Name</span><span>{f.name.trim()}</span></div>
            {f.phone && <div className="flex justify-between"><span className="text-white/60">Mobile</span><span>+91 {fmtPhone(f.phone)}</span></div>}
            {f.username.trim() && <div className="flex justify-between"><span className="text-white/60">Username</span><span>{f.username.trim().toLowerCase()}</span></div>}
          </div>
          {(loginChanged || f.password) && (
            <div className="text-xs text-amber-200 mt-3">
              {loginChanged && <>They now sign in with their new {staff || !f.phone ? "username" : "mobile number"}. </>}
              {f.password && <>Share the new password with them.</>}
            </div>
          )}
          <button onClick={onClose} className="btn-green w-full py-2.5 rounded-xl mt-5 text-sm">Done</button>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-4 space-y-3">
          <div className="rounded-xl bg-white/5 px-3 py-2 text-xs text-white/60 flex justify-between">
            <span>{target.code} • {target.status}</span><span>Reports to {owner?.name ?? "—"}</span>
          </div>
          <label className="block text-xs text-white/60">Full name<input autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} className={`${inputCls} mt-1`} /></label>
          {!staff && (
            <label className="block text-xs text-white/60">Username <span className="text-rose-300">*</span> <span className="text-white/40">(used to sign in)</span><input value={f.username} onChange={(e) => set("username", e.target.value.toLowerCase())} autoComplete="off" autoCapitalize="none" className={`${inputCls} mt-1`} /></label>
          )}
          <label className="block text-xs text-white/60">Mobile number <span className="text-white/40">(optional)</span>
            <div className="flex items-center gap-2 mt-1"><span className="text-sm text-white/60">+91</span><input inputMode="numeric" value={f.phone} onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))} className={inputCls} /></div>
          </label>
          {staff ? (
            <label className="block text-xs text-white/60">Username<input value={f.username} onChange={(e) => set("username", e.target.value.toLowerCase())} autoComplete="off" autoCapitalize="none" className={`${inputCls} mt-1`} /></label>
          ) : (
            <label className="block text-xs text-white/60">State
              <select value={f.state} onChange={(e) => set("state", e.target.value)} className={`${inputCls} mt-1`}>
                <option value="" className="bg-[#0d1335]">—</option>
                {STATES.map((st) => <option key={st} className="bg-[#0d1335]">{st}</option>)}
              </select>
            </label>
          )}
          <label className="block text-xs text-white/60">New password <span className="text-white/40">(leave blank to keep the current one)</span>
            <input type="password" value={f.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" className={`${inputCls} mt-1`} />
          </label>
          {loginChanged && <div className="text-[11px] text-amber-200">This changes what they sign in with.</div>}
          {err && <div className="text-xs text-rose-300">{err}</div>}
          <button type="submit" disabled={busy || !dirty} className="btn-green w-full py-2.5 rounded-xl text-sm !mt-5">{busy ? "Saving…" : "Save changes"}</button>
        </form>
      )}
    </Modal>
  );
}


/** Credentials are generated for the admin so they only have to copy-paste them to the new user. Usernames are
 *  `kb` + 6 digits for players and a role prefix for staff; passwords are 8 unambiguous letters/digits. */
const USERNAME_PREFIX: Record<Role, string> = { superadmin: "sa", admin: "ad", agent: "ag", player: "kb" };
function genUsername(role: Role, taken: Set<string | null>): string {
  const prefix = USERNAME_PREFIX[role] ?? "kb";
  for (let i = 0; i < 50; i++) {
    const u = prefix + String(100000 + Math.floor(Math.random() * 900000));
    if (!taken.has(u)) return u;
  }
  return prefix + Date.now().toString().slice(-6);
}
function genPassword(len = 8): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(len);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 0xffffffff);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
  return /\d/.test(out) ? out : out.slice(0, -1) + "7";
}

function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" onClick={copy} className={className ?? "shrink-0 p-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10"} title="Copy" aria-label={label ?? "Copy"}>
      {copied ? <Check size={15} className="text-emerald-300" /> : <Copy size={15} />}
      {label && <span>{copied ? "Copied!" : label}</span>}
    </button>
  );
}

/** Text input with "regenerate" and "copy" buttons (used for auto-generated username / password). */
function GenField({ value, onChange, onRegen, autoComplete }: { value: string; onChange: (v: string) => void; onRegen: () => void; autoComplete?: string }) {
  return (
    <div className="flex items-center gap-1.5 mt-1">
      <input value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete ?? "off"} autoCapitalize="none" spellCheck={false} className={`${inputCls} font-mono`} />
      <button type="button" onClick={onRegen} className="shrink-0 p-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10" title="Generate new" aria-label="Generate new"><RefreshCw size={15} /></button>
      <CopyButton text={value} />
    </div>
  );
}

function CreateModal({
  role,
  me,
  accounts,
  reload,
  onClose,
  onShowDetails,
}: Ctx & {
  role: Role;
  onClose: () => void;
  onShowDetails?: (acc: Account) => void;
}) {
  const owners = ownerOptions(accounts, me, role);
  const taken = useMemo(() => new Set(accounts.map((a) => a.username).filter(Boolean)), [accounts]);
  const [f, setF] = useState(() => ({
    name: "",
    phone: "",
    username: genUsername(role, taken),
    password: genPassword(),
    state: STATES[0],
    owner: owners[0]?.id ?? me.id,
    city: "",
    partnershipName: "",
    userPart: "0",
    ourPart: "0",
    deposit: "",
    remark: "",
  }));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Account | null>(null);
  // Coins deposited with the new ID (one step): what went in, the new balance, or why it didn't.
  const [dep, setDep] = useState<{ coins: number; balance: number | null; error?: string } | null>(null);
  const isSuper = me.role === "superadmin";
  const myCoins = accounts.find((a) => a.id === me.id)?.coins ?? me.coins;
  // Game access for the new ID: games switched off here, and those already off for the account it reports to (and
  // above), which it can't have either.
  const [offGames, setOffGames] = useState<Set<string>>(new Set());
  const [parentOff, setParentOff] = useState<Set<string>>(new Set());
  const [access, setAccess] = useState<{ saved?: number; error?: string } | null>(null);
  useEffect(() => {
    let alive = true;
    loadGameAccess(f.owner).then(({ own, inherited }) => { if (alive) setParentOff(new Set([...own, ...inherited])); }).catch(() => alive && setParentOff(new Set()));
    return () => { alive = false; };
  }, [f.owner]);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(""); };
  const staff = role !== "player";
  // Admins and agents sign in to the admin console; players to the player app.
  const credsText = (acc: Account) => `🎮 Khelobaazi ${staff ? `${ROLE_LABEL[role]} ` : ""}login\nUsername: ${acc.username ?? f.username.trim().toLowerCase()}\nPassword: ${f.password}\n\nhttps://khelobaazi.in${staff ? "/admin" : ""}`;

  const submit = async () => {
    if (!f.name.trim()) return setErr("Enter a name");
    if (f.phone && !/^\d{10}$/.test(f.phone)) return setErr("Enter a 10-digit mobile number");
    if (!/^[a-z0-9._]{3,}$/i.test(f.username.trim())) return setErr("Username: at least 3 letters, numbers, dots or underscores");
    if (f.password.length < 6) return setErr("Password must be at least 6 characters");
    if (staff) {
      const up = Number(f.userPart), our = Number(f.ourPart);
      if (f.userPart === "" || !(up >= 0 && up <= 100) || !(our >= 0 && our <= 100) || up + our > 100)
        return setErr("User Part + Our Part must be between 0 and 100");
    }
    const coinsIn = f.deposit.trim() === "" ? 0 : Number(f.deposit);
    if (!Number.isInteger(coinsIn) || coinsIn < 0) return setErr("Deposit must be a whole number of coins");
    if (coinsIn > 0 && !isSuper && coinsIn > myCoins) return setErr(`You only have ₹ ${myCoins.toLocaleString("en-IN")} — deposit that or less`);
    setBusy(true);
    try {
      const acc = await createAccount({
        role,
        name: f.name.trim(),
        phone: f.phone,
        username: f.username.trim() || undefined,
        password: f.password,
        parentId: f.owner,
        state: staff ? f.city.trim() || undefined : f.state,
        meta: staff
          ? {
            partnershipName: f.partnershipName.trim(),
            userPart: Number(f.userPart),
            ourPart: Number(f.ourPart) || 0,
            remark: f.remark.trim(),
            city: f.city.trim(),
            creditPts: coinsIn,
            exposure: 0,
            casinoPts: 0,
            sportsPts: 0,
            thirdPartyPts: 0,
          }
          : undefined,
      });
      // The deposit, straight after the ID exists: the same transfer as the D button (a ledger line on both sides
      // with sender, receiver and time, an audit entry, and the giver's balance checked by the database).
      const toLock = [...offGames].filter((g) => !parentOff.has(g));
      if (toLock.length) {
        try { setAccess({ saved: (await saveGameAccess(acc.id, toLock)).length }); }
        catch (e) { setAccess({ error: errText(e) }); }
      }
      if (coinsIn > 0) {
        try {
          await transferCoins(acc.id, coinsIn, `Deposit • ${me.name} → ${acc.name} • New ID ${acc.code}`);
          setDep({ coins: coinsIn, balance: coinsIn }); // a new ID starts at 0
        } catch (e) {
          setDep({ coins: coinsIn, balance: null, error: errText(e) });
        }
      }
      await reload();
      setDone(acc);
    } catch (e) {
      setErr(errText(e));
    }
    setBusy(false);
  };

  return (
    <Modal title={done ? `${ROLE_LABEL[role]} created` : `New ${ROLE_LABEL[role]}`} onClose={onClose}>
      {done ? (
        <>
          <div className="mt-4 rounded-xl bg-neon-400/10 border border-neon-400/20 p-4 text-sm space-y-1.5">
            <div className="flex justify-between"><span className="text-white/60">ID</span><b>{done.code}</b></div>
            <div className="flex justify-between"><span className="text-white/60">Name</span><span>{done.name}</span></div>
            {done.phone && <div className="flex justify-between"><span className="text-white/60">Mobile</span><span>+91 {fmtPhone(done.phone)}</span></div>}
            {done.username && <div className="flex justify-between"><span className="text-white/60">Username</span><span className="font-mono">{done.username}</span></div>}
            <div className="flex justify-between"><span className="text-white/60">Password</span><span className="font-mono">{f.password}</span></div>
            {staff && <div className="flex justify-between"><span className="text-white/60">City</span><span>{f.city}</span></div>}
            {staff && <div className="flex justify-between"><span className="text-white/60">Partnership</span><span>{f.partnershipName} ({f.userPart}%)</span></div>}
            <div className="flex justify-between"><span className="text-white/60">Coins</span>
              <span className={dep?.error ? "text-rose-300" : "text-gold-300 font-semibold"}>
                {!dep ? "₹ 0" : dep.error ? "Not deposited" : `₹ ${(dep.balance ?? dep.coins).toLocaleString("en-IN")}`}
              </span>
            </div>
          </div>
          {dep && !dep.error && <div className="text-xs text-emerald-300/90 mt-2">✓ ₹ {dep.coins.toLocaleString("en-IN")} deposited to {done.name}. It is in their statement and yours.</div>}
          {access?.saved != null && <div className="text-xs text-emerald-300/90 mt-2">✓ {access.saved} game{access.saved === 1 ? "" : "s"} switched off for {done.name}{staff ? " and everyone under them" : ""}.</div>}
          {access?.error && <div className="text-xs text-rose-300 mt-2">Game access wasn&apos;t saved: {access.error}. Set it from their details card → Games.</div>}
          {dep?.error && <div className="text-xs text-rose-300 mt-2">The ID was created, but the deposit didn&apos;t go through: {dep.error}. Use the D button in the list to deposit.</div>}
          <CopyButton text={credsText(done)} label="Copy username & password" className="btn-ghost w-full mt-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5" />
          <div className="text-xs text-emerald-300/90 mt-3">
            {staff ? `✓ ${ROLE_LABEL[role]} created successfully! Open their details card below:` : `They sign in to the player app with username "${done.username}"${done.phone ? " (or their mobile number)" : ""} and this password.`}
          </div>
          <div className="flex items-center gap-2 mt-5">
            {onShowDetails && staff && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onShowDetails(done);
                }}
                className="btn-green flex-1 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md"
              >
                <Eye size={15} /> View Details Card
              </button>
            )}
            <button onClick={onClose} className="btn-ghost px-4 py-2.5 rounded-xl text-xs font-semibold">Done</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-4 space-y-3 max-h-[75vh] overflow-y-auto pr-1">
          <label className="block text-xs text-white/60">Full name<input autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} className={`${inputCls} mt-1`} /></label>
          {!staff && (
            <label className="block text-xs text-white/60">Username <span className="text-rose-300">*</span> <span className="text-white/40">(auto-generated • used to sign in)</span>
              <GenField value={f.username} onChange={(v) => set("username", v.toLowerCase())} onRegen={() => set("username", genUsername(role, taken))} autoComplete="username" />
            </label>
          )}
          <label className="block text-xs text-white/60">Mobile number <span className="text-white/40">(optional)</span>
            <div className="flex items-center gap-2 mt-1"><span className="text-sm text-white/60">+91</span><input inputMode="numeric" value={f.phone} onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))} className={inputCls} /></div>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {staff ? (
              <label className="block text-xs text-white/60">Username <span className="text-white/40">(auto)</span>
                <GenField value={f.username} onChange={(v) => set("username", v.toLowerCase())} onRegen={() => set("username", genUsername(role, taken))} autoComplete="username" />
              </label>
            ) : (
              <label className="block text-xs text-white/60">State<select value={f.state} onChange={(e) => set("state", e.target.value)} className={`${inputCls} mt-1`}>{STATES.map((s) => <option key={s} className="bg-[#0d1335]">{s}</option>)}</select></label>
            )}
            <label className="block text-xs text-white/60">Password <span className="text-white/40">(auto)</span>
              <GenField value={f.password} onChange={(v) => set("password", v)} onRegen={() => set("password", genPassword())} autoComplete="new-password" />
            </label>
          </div>
          {owners.length > 1 && (
            <label className="block text-xs text-white/60">Reports to
              <select value={f.owner} onChange={(e) => set("owner", e.target.value)} className={`${inputCls} mt-1`}>
                {owners.map((o) => <option key={o.id} value={o.id} className="bg-[#0d1335]">{o.id === me.id ? `Me (${o.name})` : `${o.name} — ${ROLE_LABEL[o.role]}`}</option>)}
              </select>
            </label>
          )}

          <label className="block text-xs text-white/60">Deposit coins <span className="text-white/40">(optional • credited as soon as the ID is created)</span>
            <input type="number" inputMode="numeric" min={0} value={f.deposit} onChange={(e) => set("deposit", e.target.value.replace(/[^\d]/g, ""))} placeholder="0" className={`${inputCls} mt-1`} />
            <span className="block text-[11px] text-white/40 mt-1">{isSuper ? "Super Admin: coins are minted for the new ID." : `From your balance: ₹ ${myCoins.toLocaleString("en-IN")}`}</span>
          </label>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300 mb-1"><Gamepad2 size={13} /> Game access</div>
            <div className="text-[11px] text-white/45 mb-2">{staff ? `Games switched off here are hidden for this ${ROLE_LABEL[role].toLowerCase()} and everyone under them.` : "Games switched off here are hidden for this player."} Change it later from their details card → Games.</div>
            <GameAccessPicker locked={offGames} inherited={parentOff} onChange={setOffGames} compact />
          </div>

          {staff && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-white/80">
                <span className="flex items-center gap-1.5 text-sky-300">
                  <Briefcase size={13} /> Partnership & Exchange Details
                </span>
                <span className="text-[10px] text-white/40">Allpanel Style</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-xs text-white/60 col-span-2">City
                  <input value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="City" className={`${inputCls} mt-1`} />
                </label>
              </div>

              <label className="block text-xs text-white/60">Partnership Name
                <input value={f.partnershipName} onChange={(e) => set("partnershipName", e.target.value)} placeholder="Partnership name" className={`${inputCls} mt-1`} />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-xs text-white/60">User Part (%)
                  <input type="number" value={f.userPart} onChange={(e) => set("userPart", e.target.value)} placeholder="0" className={`${inputCls} mt-1`} />
                </label>
                <label className="block text-xs text-white/60">Our Part (%)
                  <input type="number" value={f.ourPart} onChange={(e) => set("ourPart", e.target.value)} placeholder="0" className={`${inputCls} mt-1`} />
                </label>
              </div>

              <label className="block text-xs text-white/60">Remark
                <input value={f.remark} onChange={(e) => set("remark", e.target.value)} placeholder="Optional" className={`${inputCls} mt-1`} />
              </label>
            </div>
          )}

          {err && <div className="text-xs text-rose-300">{err}</div>}
          <button type="submit" disabled={busy} className="btn-green w-full py-2.5 rounded-xl text-sm !mt-5">{busy ? "Creating…" : Number(f.deposit) > 0 ? `Create ${ROLE_LABEL[role]} & deposit ₹ ${Number(f.deposit).toLocaleString("en-IN")}` : `Create ${ROLE_LABEL[role]}`}</button>
        </form>
      )}
    </Modal>
  );
}

function CoinsModal({ target, me, reload, onClose, initialDir = "give" }: Ctx & { target: Account; onClose: () => void; initialDir?: "give" | "take" }) {
  const [dir, setDir] = useState<"give" | "take">(initialDir);
  const [amt, setAmt] = useState("");
  const [remark, setRemark] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const sa = me.role === "superadmin";
  const n = Number(amt);
  const submit = async () => {
    if (!Number.isInteger(n) || n <= 0) return setErr("Enter a whole number of coins");
    if (dir === "give" && !sa && n > me.coins) return setErr(`You only have ${coins(me.coins)}`);
    if (dir === "take" && n > target.coins) return setErr(`${target.name} only has ${coins(target.coins)}`);
    setBusy(true);
    try {
      // The same note goes on both ledger rows (theirs and, unless Super Admin, yours), so it names both sides.
      const r = remark.trim();
      const note = r ? `${dir === "give" ? "Deposit" : "Withdrawal"} • ${me.name} ${dir === "give" ? "→" : "←"} ${target.name} • ${r}` : undefined;
      await transferCoins(target.id, dir === "give" ? n : -n, note);
      await reload();
      onClose();
    } catch (e) {
      setErr(errText(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Coins • ${target.name}`} onClose={onClose}>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-white/5 p-3"><div className="text-[11px] text-white/50">{target.name}</div><div className="font-semibold text-gold-300">{coins(target.coins)}</div></div>
        <div className="rounded-xl bg-white/5 p-3"><div className="text-[11px] text-white/50">You</div><div className="font-semibold text-gold-300">{sa ? "Unlimited" : coins(me.coins)}</div></div>
      </div>
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 mt-4">
        {(["give", "take"] as const).map((d) => (
          <button key={d} onClick={() => { setDir(d); setErr(""); }} className={`rounded-lg py-2 text-xs font-medium ${dir === d ? "btn-green" : "text-white/70"}`}>{d === "give" ? (sa ? "Create & give" : "Give coins") : "Take back"}</button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input autoFocus inputMode="numeric" value={amt} onChange={(e) => { setAmt(e.target.value.replace(/\D/g, "")); setErr(""); }} placeholder="Amount" className={`${inputCls} mt-3 text-lg`} />
        <div className="flex gap-2 mt-2">{[100, 500, 1000, 5000].map((v) => <button type="button" key={v} onClick={() => setAmt(String(v))} className="pill bg-white/5 px-3 py-1 text-xs">{v.toLocaleString("en-IN")}</button>)}</div>
        <input value={remark} onChange={(e) => setRemark(e.target.value.slice(0, 120))} placeholder="Remark (optional) — e.g. UPI ref, cash, bonus" className={`${inputCls} mt-3`} />
        <div className="text-[11px] text-white/50 mt-3">
          {dir === "give" ? (sa ? "New coins are created and added to their balance." : "Coins move from your balance to theirs.") : sa ? "Coins are removed from their balance." : "Coins move from their balance back to yours."}
        </div>
        {err && <div className="text-xs text-rose-300 mt-2">{err}</div>}
        <button type="submit" disabled={busy} className="btn-green w-full py-2.5 rounded-xl text-sm mt-4">{busy ? "Saving…" : dir === "give" ? "Give coins" : "Take back coins"}</button>
      </form>
    </Modal>
  );
}

const NET_ORDER: Role[] = ["admin", "agent", "player"];
const NET_PLURAL: Record<Role, string> = { superadmin: "Super Admins", admin: "Admins", agent: "Agents", player: "Players" };

// Drill-down network: the open account's direct children, one role at a time. Tapping an admin or agent opens
// its own children (Super Admin → Admins, Admin → Agents, Agent → Players); the breadcrumb walks back up.
function NetworkView({ me, accounts }: Ctx) {
  const kidsOf = useMemo(() => {
    const m = new Map<string, Account[]>();
    for (const a of accounts) if (a.parentId) m.set(a.parentId, [...(m.get(a.parentId) ?? []), a]);
    return m;
  }, [accounts]);
  const [path, setPath] = useState<string[]>([me.id]);
  const [role, setRole] = useState<Role | null>(null);
  const [q, setQ] = useState("");
  const byId = (id: string) => (id === me.id ? me : accounts.find((a) => a.id === id));
  const trail = path.map(byId).filter((a): a is Account => !!a);
  const cur = trail[trail.length - 1] ?? me;
  const kids = kidsOf.get(cur.id) ?? [];
  const roles = NET_ORDER.filter((r) => kids.some((k) => k.role === r));
  const shown = role && roles.includes(role) ? role : CREATES[cur.role].find((r) => roles.includes(r)) ?? roles[0];
  const needle = q.trim().toLowerCase();
  const list = kids
    .filter((k) => k.role === shown)
    .filter((k) => !needle || k.name.toLowerCase().includes(needle) || k.code.toLowerCase().includes(needle) || (k.phone ?? "").includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const go = (ids: string[]) => { setPath(ids); setRole(null); setQ(""); };
  const summary = (a: Account) => {
    const ks = kidsOf.get(a.id) ?? [];
    return NET_ORDER.map((r) => [r, ks.filter((k) => k.role === r).length] as const).filter(([, n]) => n).map(([r, n]) => `${n} ${(n === 1 ? ROLE_LABEL[r] : NET_PLURAL[r]).toLowerCase()}`).join(" · ");
  };
  return (
    <>
      <Title t="Network" s="Tap an Admin to see its Agents, tap an Agent to see its Players" />
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-sm mb-3 -mx-1 px-1">
        {trail.map((a, i) => (
          <span key={a.id} className="flex items-center gap-1 shrink-0">
            {i > 0 && <ChevronRight size={14} className="text-white/30" />}
            <button onClick={() => go(path.slice(0, i + 1))} disabled={i === trail.length - 1} className={`pill px-3 py-1 ${i === trail.length - 1 ? "bg-neon-400/15 text-neon-400 font-medium" : "bg-white/5 text-white/70 hover:bg-white/10"}`}>
              {a.name}
            </button>
          </span>
        ))}
      </div>
      <div className="card p-3">
        <div className="flex items-center gap-2 px-1 pb-3 border-b border-white/5">
          {trail.length > 1 && (
            <button onClick={() => go(path.slice(0, -1))} className="shrink-0 rounded-lg bg-white/5 p-1.5 hover:bg-white/10" aria-label="Back">
              <ChevronRight size={16} className="rotate-180" />
            </button>
          )}
          <div className="min-w-0">
            <div className="font-semibold truncate">{cur.name} <span className="text-[11px] font-normal text-white/40">{cur.code}</span></div>
            <div className="text-[11px] text-white/50">{ROLE_LABEL[cur.role]}{kids.length ? ` • ${summary(cur)}` : ""}</div>
          </div>
        </div>
        {roles.length > 1 && (
          <div className="flex gap-2 pt-3 overflow-x-auto no-scrollbar">
            {roles.map((r) => (
              <button key={r} onClick={() => setRole(r)} className={`pill shrink-0 px-3 py-1 text-xs font-medium ${shown === r ? "btn-green" : "bg-white/5 text-white/70"}`}>
                {NET_PLURAL[r]} ({kids.filter((k) => k.role === r).length})
              </button>
            ))}
          </div>
        )}
        {kids.filter((k) => k.role === shown).length > 8 && (
          <div className="relative mt-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${NET_PLURAL[shown ?? "player"].toLowerCase()}`} className={`${inputCls} pl-8 text-sm`} />
          </div>
        )}
        <div className="mt-2">
          {!kids.length && <div className="py-8 text-center text-sm text-white/40">{cur.name} hasn&apos;t created anyone yet</div>}
          {kids.length > 0 && !list.length && <div className="py-8 text-center text-sm text-white/40">No match</div>}
          {list.map((k) => {
            const open = k.role !== "player";
            const sub = open ? summary(k) : "";
            return (
              <button key={k.id} onClick={() => open && go([...path, k.id])} disabled={!open} className={`w-full flex items-center gap-2 px-2 py-2.5 text-left rounded-lg ${open ? "hover:bg-white/[.04] active:bg-white/[.06]" : "cursor-default"}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-medium truncate ${k.status === "Frozen" ? "text-white/40 line-through" : ""}`}>{k.name}</span>
                    <span className="text-[11px] text-white/40 shrink-0">{k.code}</span>
                  </div>
                  <div className="text-[11px] text-white/45 truncate">{open ? sub || "No one created yet" : coins(k.coins)}</div>
                </div>
                <Pill tone={k.role === "admin" ? "amber" : k.role === "agent" ? "gray" : "green"}>{ROLE_LABEL[k.role]}</Pill>
                {open && <ChevronRight size={16} className="shrink-0 text-white/40" />}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

function BotsView() {
  const { cfg, err: saveErr, setAuto: saveAuto, add: saveAdd, toggle, remove, addBal } = useBotConfig();
  const topUp = (b: BotProfile) => {
    const v = window.prompt(`Add coins to ${b.name}'s table balance (now ${b.bal.toLocaleString("en-IN")}). Use a minus sign to take away.`, "10000");
    const n = Number((v ?? "").replace(/[^\d-]/g, ""));
    if (!v || !Number.isFinite(n) || n === 0) return;
    addBal(b, n);
  };
  const [sample, setSample] = useState<string[]>([]);
  const [form, setForm] = useState<{ name: string; emoji: string; bal: string } | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [bulk, setBulk] = useState(10);
  useEffect(() => setSample(Array.from({ length: 10 }, randomName)), []);
  const active = cfg.custom.filter((b) => b.active).length;
  const list = cfg.custom.filter((b) => b.name.toLowerCase().includes(q.toLowerCase()));
  const setAuto = (on: boolean) => saveAuto(on);
  const add = () => {
    if (!form) return;
    const name = form.name.trim();
    if (name.length < 3) return setErr("Name needs at least 3 characters");
    if (cfg.custom.some((b) => b.name.toLowerCase() === name.toLowerCase())) return setErr("A bot with this name already exists");
    saveAdd([{ name, emoji: form.emoji, bal: Number(form.bal) || randomBal() }], `Bot created • ${name}`);
    setForm(null);
  };
  const generate = () => {
    const taken = new Set(cfg.custom.map((b) => b.name.toLowerCase()));
    const made: { name: string; emoji: string; bal: number }[] = [];
    for (let guard = 0; made.length < bulk && guard < bulk * 20; guard++) {
      const name = randomName();
      if (taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      made.push({ name, emoji: BOT_AVATARS[Math.floor(Math.random() * BOT_AVATARS.length)], bal: randomBal() });
    }
    saveAdd(made, `Generated ${made.length} bots`);
  };
  const input = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-neon-400";

  return (
    <>
      <Title t="Bots" s="Opponents that fill seats at every table • always shown with a BOT label" right={
        <button onClick={() => { setForm({ name: "", emoji: BOT_AVATARS[0], bal: "" }); setErr(""); }} className="btn-green rounded-xl px-3.5 py-2 text-sm flex items-center gap-1.5 whitespace-nowrap"><UserPlus size={16} />New Bot</button>
      } />

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-5 lg:col-span-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-medium flex items-center gap-2"><Sparkles size={16} className="text-neon-400" /> Auto-generate unlimited bots</div>
              <div className="text-xs text-white/50 mt-1 max-w-md">
                {cfg.auto
                  ? "On — every table gets freshly generated names and avatars, mixed with your custom bots. Players rarely see the same opponent twice."
                  : "Off — only your custom bots below take seats. Generated names fill in only when there aren't enough active custom bots for a table."}
              </div>
            </div>
            <button onClick={() => setAuto(!cfg.auto)} className={`w-11 h-6 shrink-0 rounded-full p-0.5 transition-colors ${cfg.auto ? "bg-neon-500" : "bg-white/15"}`}>
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${cfg.auto ? "translate-x-5" : ""}`} />
            </button>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <div className="text-[11px] text-white/50">Sample of generated names</div>
            <button onClick={() => setSample(Array.from({ length: 10 }, randomName))} className="text-[11px] text-neon-400 flex items-center gap-1"><RotateCcw size={12} />Shuffle</button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">{sample.map((n, i) => <span key={i} className="pill bg-white/5 px-2.5 py-1 text-xs">{n}</span>)}</div>
          {saveErr && <div className="mt-3 text-xs text-rose-300">{saveErr}</div>}
          {!cfg.auto && active < 5 && <div className="mt-3 text-xs text-amber-300">Only {active} active custom bots — tables need 5, so generated names will fill the rest.</div>}
        </div>
        <div className="card p-5">
          <div className="text-[11px] text-white/50">Custom bots</div>
          <div className="text-2xl font-semibold mt-1">{cfg.custom.length}</div>
          <div className="text-[11px] text-white/50">{active} active</div>
          <div className="mt-4 text-[11px] text-white/50">Bulk generate</div>
          <div className="flex gap-2 mt-1.5">
            <select value={bulk} onChange={(e) => setBulk(Number(e.target.value))} className="bg-white/5 border border-white/10 rounded-xl px-3 text-sm outline-none">
              {[10, 25, 50, 100].map((n) => <option key={n} value={n} className="bg-[#0d1335]">{n}</option>)}
            </select>
            <button onClick={generate} className="btn-ghost rounded-xl px-3 py-2 text-xs flex-1 flex items-center justify-center gap-1.5"><Sparkles size={14} />Generate {bulk}</button>
          </div>
        </div>
      </div>

      <div className="card flex items-center gap-2 px-4 py-2.5 my-4"><Search size={16} className="text-white/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search bots" className="bg-transparent outline-none text-sm flex-1" /></div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead><tr className="text-left text-[11px] text-white/50 border-b border-white/5">{["Bot", "Table balance", "Created", "Status", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {list.slice(0, 200).map((b) => (
              <tr key={b.id} className="border-b border-white/5 last:border-0">
                <td className="px-4 py-2.5"><div className="flex items-center gap-2.5"><span className="text-xl">{b.emoji}</span><div><div className="font-medium">{b.name}</div><div className="text-[11px] text-white/50">{b.id}</div></div></div></td>
                <td className="px-4 py-2.5 tabular-nums">{coins(b.bal)}</td>
                <td className="px-4 py-2.5 text-white/70">{b.created}</td>
                <td className="px-4 py-2.5"><Pill tone={b.active ? "green" : "gray"}>{b.active ? "Active" : "Disabled"}</Pill></td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <button onClick={() => topUp(b)} className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs mr-1.5">+ Balance</button>
                  <button onClick={() => toggle(b)} className="btn-ghost rounded-lg px-2.5 py-1.5 text-xs">{b.active ? "Disable" : "Enable"}</button>
                  <button onClick={() => remove(b)} aria-label="Delete" className="btn-ghost rounded-lg px-2 py-1.5 text-xs ml-2 inline-flex items-center"><Trash2 size={13} /></button>
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-white/50">{cfg.custom.length ? "No bots match." : cfg.auto ? "No custom bots — tables use auto-generated bots. Add named bots or bulk-generate a roster." : "No custom bots yet."}</td></tr>}
          </tbody>
        </table>
        {list.length > 200 && <div className="px-4 py-2 text-[11px] text-white/40">Showing 200 of {list.length} — search to narrow down.</div>}
      </div>

      {form && (
        <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" onClick={() => setForm(null)}>
          <form onSubmit={(e) => { e.preventDefault(); add(); }} className="card w-full max-w-md p-6 bg-[#0d1335]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><div className="text-lg font-semibold">New Bot</div><button type="button" onClick={() => setForm(null)} className="text-white/50"><X size={18} /></button></div>
            <label className="block text-xs text-white/60 mt-4">Display name
              <div className="flex gap-2 mt-1">
                <input autoFocus value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setErr(""); }} className={input} />
                <button type="button" onClick={() => setForm({ ...form, name: randomName() })} className="btn-ghost rounded-xl px-3 text-xs whitespace-nowrap">Random</button>
              </div>
            </label>
            <div className="text-xs text-white/60 mt-3">Avatar</div>
            <div className="grid grid-cols-8 gap-1.5 mt-1">
              {BOT_AVATARS.map((e) => <button type="button" key={e} onClick={() => setForm({ ...form, emoji: e })} className={`text-xl rounded-lg py-1 ${form.emoji === e ? "bg-neon-400/25 ring-1 ring-neon-400" : "bg-white/5"}`}>{e}</button>)}
            </div>
            <label className="block text-xs text-white/60 mt-3">Table balance shown (coins) <span className="text-white/40">— blank for random</span>
              <input inputMode="numeric" value={form.bal} onChange={(e) => setForm({ ...form, bal: e.target.value.replace(/\D/g, "") })} className={`${input} mt-1`} />
            </label>
            {err && <div className="text-xs text-rose-300 mt-3">{err}</div>}
            <button type="submit" className="btn-green w-full py-2.5 rounded-xl text-sm mt-5">Create Bot</button>
          </form>
        </div>
      )}
    </>
  );
}

/** One game's admin settings (app_settings.games[id]). The same values apply to every player. */
type GameCfg = { enabled?: boolean; min_bet?: number; max_bet?: number; rake?: number; rtp?: number; turn?: number; blind_limit?: number; bot_speed?: "slow" | "normal" | "fast"; outcome_mode?: "fair" | "force_win" | "force_loss" };
type Field = "bets" | "rake" | "rtp" | "turn" | "blind_limit" | "bot_speed";
const CONFIG_GAMES: { id: GameId; fields: Field[]; note: string }[] = [
  { id: "teen-patti", fields: ["rake", "turn", "blind_limit"], note: "Fee is taken from each pot. Boots follow the table list" },
  { id: "rummy", fields: ["rake", "turn"], note: "13 and 21 Card. Fee on Points winnings and Pool/Deals prize pools" },
  { id: "dragon-tiger", fields: ["bets", "rtp"], note: "Limits apply to the total staked per round" },
  { id: "andar-bahar", fields: ["bets", "rtp"], note: "Limits apply to the total staked per round" },
  { id: "lucky-7", fields: ["bets", "rtp"], note: "Limits apply to the total staked per round" },
  { id: "aviator", fields: ["bets", "rtp"], note: "Limits apply to each bet slot" },
  { id: "stock-market", fields: ["bets", "rtp"], note: "Limits apply to each chip placed on Up / Down. RTP comes from the fee on every payout: RTP 91% = 9% fee" },
  { id: "roulette", fields: ["bets", "rtp"], note: "Limits apply to the total staked per spin" },
  { id: "plinko", fields: ["bets", "rtp"], note: "Limits apply to each ball" },
  { id: "blackjack", fields: ["bets", "rtp"], note: "Limits apply to each hand (double / split too)" },
  { id: "ludo", fields: ["bets", "rake", "bot_speed"], note: "Limits apply to the table entry" },
  { id: "chess", fields: ["bets", "rake", "bot_speed"], note: "Limits apply to the table entry" },
  { id: "poker", fields: ["bets", "rake", "turn"], note: "Limits apply to the table boot. Fee comes off every pot; turn time applies to every table" },
];

export function ConfigView() {
  const [cfg, setCfg] = useState<Record<string, GameCfg> | null>(null);
  const [draft, setDraft] = useState<Record<string, GameCfg>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const load = async () => {
    const { data } = await supabase().from("app_settings").select("value").eq("key", "games").maybeSingle();
    const v = (data?.value ?? {}) as Record<string, GameCfg>;
    setCfg(v);
    setDraft(v);
  };
  useEffect(() => { load(); }, []);
  const get = (id: string) => draft[id] ?? {};
  const set = (id: string, patch: Partial<GameCfg>) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const save = async (id: string) => {
    const d = get(id), old = cfg?.[id] ?? {};
    const changed: Record<string, unknown> = {};
    for (const k of ["enabled", "min_bet", "max_bet", "rake", "rtp", "turn", "blind_limit", "bot_speed", "outcome_mode"] as (keyof GameCfg)[]) {
      if (d[k] !== old[k]) changed[k] = d[k] === undefined || (d[k] as unknown) === "" ? null : d[k];
    }
    if (id === "stock-market" && changed.rake === null) changed.rake = 100 - RTP["stock-market"]!.def; // a blank RTP is the default, not "no fee"
    const { error } = await supabase().rpc("set_game_settings", { p_game: id, p_cfg: changed });
    setMsg((m) => ({ ...m, [id]: error ? (/set_game_settings/.test(errText(error)) ? "Run migration 018/020 first" : errText(error)) : "Saved — applies to new bets and tables" }));
    if (!error) load();
  };
  // Lock / unlock saves straight away (other changes wait for Save).
  const toggleOpen = async (id: string, on: boolean) => {
    set(id, { enabled: on });
    const { error } = await supabase().rpc("set_game_settings", { p_game: id, p_cfg: { enabled: on } });
    if (error) {
      set(id, { enabled: cfg?.[id]?.enabled });
      const t = errText(error);
      return setMsg((m) => ({ ...m, [id]: /unknown game/i.test(t) ? "Run migration 037 first" : /set_game_settings/.test(t) ? "Run migration 018/020 first" : t }));
    }
    setCfg((c) => ({ ...c, [id]: { ...c?.[id], enabled: on } }));
    setMsg((m) => ({ ...m, [id]: on ? "Saved — unlocked, players can play" : "Saved — locked, no new bets or tables" }));
  };
  const num = (v: string) => (v === "" ? undefined : Number(v));

  return (
    <>
      <Title t="Game Config" s="Lock or unlock each game with its switch. Same rules for every player. Changes are written to the audit log." />
      <div className="grid md:grid-cols-2 gap-4">
        {CONFIG_GAMES.map(({ id, fields, note }) => {
          const g = GAMES.find((x) => x.id === id)!;
          const d = get(id);
          const on = d.enabled ?? true;
          const dirty = cfg && JSON.stringify(cfg[id] ?? {}) !== JSON.stringify(d);
          return (
            <div key={id} className={`card p-5 ${on ? "" : "opacity-80"}`}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg grid place-items-center overflow-hidden" style={{ background: `linear-gradient(160deg,${g.from},${g.to})` }}><div className="scale-[.5]"><GameIcon id={g.id} /></div></div>
                <div className="flex-1">
                  <div className="font-medium">{g.name}</div>
                  <div className={`text-[11px] ${on ? "text-neon-400" : "text-rose-300"}`}>{on ? "🔓 Unlocked — players can play" : "🔒 Locked — no new bets or tables"}</div>
                </div>
                <button onClick={() => toggleOpen(id, !on)} className={`w-11 h-6 rounded-full p-0.5 transition-colors ${on ? "bg-neon-500" : "bg-white/15"}`} aria-label={on ? "Lock game" : "Unlock game"}>
                  <div className={`w-5 h-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
                </button>
              </div>
              {cfg ? (
                <>
                  <div className="grid grid-cols-2 gap-3 mt-4">
                    {fields.includes("bets") && <>
                      <label className="text-xs text-white/60">Min bet (coins)<input type="number" min={1} placeholder="No limit" value={d.min_bet ?? ""} onChange={(e) => set(id, { min_bet: num(e.target.value) })} className={`${inputCls} mt-1`} /></label>
                      <label className="text-xs text-white/60">Max bet (coins)<input type="number" min={1} placeholder="No limit" value={d.max_bet ?? ""} onChange={(e) => set(id, { max_bet: num(e.target.value) })} className={`${inputCls} mt-1`} /></label>
                    </>}
                    {fields.includes("rake") && <label className="text-xs text-white/60">Platform fee %<input type="number" min={0} max={25} step={0.5} placeholder={id === "teen-patti" || id === "poker" ? "5" : id === "stock-market" ? "1" : "10"} value={d.rake ?? ""} onChange={(e) => set(id, { rake: num(e.target.value) })} className={`${inputCls} mt-1`} /></label>}
                    {fields.includes("rtp") && (() => {
                      const r = RTP[id]!;
                      // Stock Market keeps its RTP as the platform fee (100 − RTP).
                      const val = id === "stock-market" ? (d.rake == null ? "" : String(100 - d.rake)) : d.rtp ?? "";
                      const put = (v: string) => (id === "stock-market" ? set(id, { rake: v === "" ? undefined : 100 - Number(v) }) : set(id, { rtp: num(v) }));
                      return (
                        <label className="text-xs text-white/60">RTP % <span className="text-white/35">({id === "stock-market" ? 75 : 70}–{r.max})</span>
                          <input type="number" min={id === "stock-market" ? 75 : 70} max={r.max} step={0.5} placeholder={String(r.def)} value={val} onChange={(e) => put(e.target.value)} className={`${inputCls} mt-1`} />
                        </label>
                      );
                    })()}
                    {fields.includes("turn") && <label className="text-xs text-white/60">Turn time (seconds)<input type="number" min={10} max={90} placeholder={id === "rummy" ? "30" : "15"} value={d.turn ?? ""} onChange={(e) => set(id, { turn: num(e.target.value) })} className={`${inputCls} mt-1`} /></label>}
                    {fields.includes("blind_limit") && <label className="text-xs text-white/60">Blind chaals per player<input type="number" min={1} max={10} placeholder="3" value={d.blind_limit ?? ""} onChange={(e) => set(id, { blind_limit: num(e.target.value) })} className={`${inputCls} mt-1`} /></label>}
                    {fields.includes("bot_speed") && (
                      <label className="text-xs text-white/60">Bot speed
                        <select value={d.bot_speed ?? "normal"} onChange={(e) => set(id, { bot_speed: e.target.value as GameCfg["bot_speed"] })} className={`${inputCls} mt-1`}>
                          <option value="slow">Slow (relaxed)</option><option value="normal">Normal</option><option value="fast">Fast</option>
                        </select>
                      </label>
                    )}
                    <label className="text-xs text-white/60">Win / Loss Command
                      <select value={d.outcome_mode ?? "fair"} onChange={(e) => set(id, { outcome_mode: e.target.value as GameCfg["outcome_mode"] })} className={`${inputCls} mt-1`}>
                        <option value="fair">⚖️ Fair (RNG)</option>
                        <option value="force_loss">🔴 Force Loss (House Win)</option>
                        <option value="force_win">🟢 Force Win (Player Win)</option>
                      </select>
                    </label>
                  </div>
                  <div className="text-[11px] text-white/40 mt-2">{note}.</div>
                  {RTP[id] && (
                    <div className="text-[11px] text-amber-200/70 mt-1">
                      RTP {id === "stock-market" ? (d.rake == null ? RTP[id]!.def : 100 - d.rake) : d.rtp ?? RTP[id]!.def}% on Fair — of every ₹100 bet, about that much comes back to players over many rounds; the house keeps the rest. Force Win / Force Loss (here or in Win / Loss) override it.
                    </div>
                  )}
                  <div className="flex items-center justify-between mt-3">
                    <span className={`text-xs ${msg[id]?.startsWith("Saved") ? "text-neon-400" : "text-rose-300"}`}>{msg[id]}</span>
                    <button disabled={!dirty} onClick={() => save(id)} className="btn-green rounded-xl px-4 py-2 text-sm">Save</button>
                  </div>
                </>
              ) : <div className="text-sm text-white/50 mt-4">Loading…</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

function LimitModal({ target, reload, onClose }: { target: Account; reload: () => Promise<void>; onClose: () => void }) {
  const [val, setVal] = useState(target.dailyLimit ? String(target.dailyLimit) : "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (limit: number | null) => {
    setBusy(true);
    const { error } = await supabase().rpc("set_daily_limit", { target: target.id, p_limit: limit });
    setBusy(false);
    if (error) return setErr(/set_daily_limit/.test(errText(error)) ? "Run migration 018 first" : errText(error));
    await reload();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 px-4" onClick={onClose}>
      <div className="w-full max-w-sm card p-6" onClick={(e) => e.stopPropagation()}>
        <div className="text-lg font-semibold">Daily bet limit</div>
        <div className="text-xs text-white/50 mt-1">{target.name} • {target.code}. Total coins they can bet per day (India time), across all games.</div>
        <input type="number" min={1} value={val} onChange={(e) => { setVal(e.target.value); setErr(""); }} placeholder="e.g. 5000" className={`${inputCls} mt-4`} />
        {err && <div className="text-xs text-rose-300 mt-2">{err}</div>}
        <div className="grid grid-cols-2 gap-3 mt-5">
          <button disabled={busy} onClick={() => save(null)} className="btn-ghost rounded-xl py-2.5 text-sm">Remove limit</button>
          <button disabled={busy || !(Number(val) >= 1)} onClick={() => save(Math.floor(Number(val)))} className="btn-green rounded-xl py-2.5 text-sm">Save</button>
        </div>
      </div>
    </div>
  );
}



interface AuditRow { id: number; actor_id: string | null; actor_name: string | null; action: string; before: string | null; after: string | null; created_at: string }

const AUDIT_PAGE = 200;

// Audit action kinds, matched on the text the database writes (see write_audit callers in supabase/migrations).
const AUDIT_TYPES = [
  { id: "all", label: "All actions" },
  { id: "coins", label: "Coins given / taken" },
  { id: "created", label: "Accounts created" },
  { id: "status", label: "Freeze / unfreeze" },
  { id: "edit", label: "Account edits & limits" },
  { id: "game", label: "Game settings & outcome" },
  { id: "cricket", label: "Cricket results" },
  { id: "contact", label: "Support / WhatsApp contact" },
  { id: "signin", label: "Sign-ins" },
] as const;
type AuditType = (typeof AUDIT_TYPES)[number]["id"];

const AUDIT_SORTS = [
  { id: "new", label: "Newest first", col: "id", asc: false },
  { id: "old", label: "Oldest first", col: "id", asc: true },
  { id: "by", label: "By person (A–Z)", col: "actor_name", asc: true },
  { id: "action", label: "By action (A–Z)", col: "action", asc: true },
] as const;
type AuditSort = (typeof AUDIT_SORTS)[number]["id"];

// Filters and sorting run in the database, so they cover the whole log, not just the rows loaded so far.
function AuditView({ me, accounts }: Ctx) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [needle, setNeedle] = useState("");
  const [type, setType] = useState<AuditType>("all");
  const [actor, setActor] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<AuditSort>("new");

  // Wait for typing to pause before querying.
  useEffect(() => {
    const t = setTimeout(() => setNeedle(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);

  const people = useMemo(() => [me, ...accounts.filter((a) => a.id !== me.id && a.role !== "player")].sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.name.localeCompare(b.name))), [me, accounts]);
  // Coin movements ("Coins to X" / "Coins from X") log the receiver's balance before and after; the amount moved
  // is the difference. Other entries have no amount.
  const coinsMoved = (a: { action: string; before: string | null; after: string | null }): number | null => {
    if (!/^Coins (to|from) /.test(a.action) || !/^-?\d+$/.test(a.before ?? "") || !/^-?\d+$/.test(a.after ?? "")) return null;
    return Number(a.after) - Number(a.before);
  };
  const movedTotal = useMemo(() => {
    const amts = (rows ?? []).map(coinsMoved).filter((x): x is number => x !== null);
    return amts.length ? amts.reduce((a, b) => a + b, 0) : null;
  }, [rows]);

  const load = async (offset: number) => {
    setBusy(true);
    setErr("");
    let query = supabase().from("audit_log").select("*", { count: offset === 0 ? "exact" : undefined });
    // PostgREST's or() syntax breaks on these characters, so drop them from the search text.
    const term = needle.replace(/[,()*%\\]/g, " ").trim();
    if (term) query = query.or(["action", "actor_name", "before", "after"].map((c) => `${c}.ilike.*${term}*`).join(","));
    if (type === "coins") query = query.ilike("action", "Coins %");
    else if (type === "created") query = query.ilike("action", "% created under %");
    else if (type === "status") query = query.in("after", ["active", "frozen"]);
    else if (type === "edit") query = query.like("action", "% • %").not("action", "ilike", "Game %").not("action", "like", "Signed in%").not("action", "ilike", "Declared result%");
    else if (type === "game") query = query.ilike("action", "Game %");
    else if (type === "cricket") query = query.ilike("action", "Declared result%");
    else if (type === "contact") query = query.ilike("action", "%contact%");
    else if (type === "signin") query = query.like("action", "Signed in%");
    if (actor !== "all") query = query.eq("actor_id", actor);
    if (from) query = query.gte("created_at", new Date(from + "T00:00:00").toISOString());
    if (to) {
      const end = new Date(to + "T00:00:00");
      end.setDate(end.getDate() + 1);
      query = query.lt("created_at", end.toISOString());
    }
    const o = AUDIT_SORTS.find((x) => x.id === sort)!;
    query = query.order(o.col, { ascending: o.asc, nullsFirst: false });
    if (o.col !== "id") query = query.order("id", { ascending: false });
    const { data, error, count } = await query.range(offset, offset + AUDIT_PAGE - 1);
    setBusy(false);
    if (error) return setErr(errText(error));
    const page = (data ?? []) as AuditRow[];
    setRows((r) => (offset > 0 && r ? [...r, ...page] : page));
    if (offset === 0) setTotal(count ?? null);
  };
  useEffect(() => {
    setRows(null);
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle, type, actor, from, to, sort]);

  const filtered = !!needle || type !== "all" || actor !== "all" || !!from || !!to;
  const reset = () => { setQ(""); setNeedle(""); setType("all"); setActor("all"); setFrom(""); setTo(""); setSort("new"); };
  const more = rows !== null && total !== null && rows.length < total;
  const sel = `${inputCls} py-2`;
  return (
    <>
      <Title t="Audit Log" s="Every action with who did it, when, and before/after values" />
      <div className="card p-3 mb-3 space-y-2">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search action, name, ID, before / after…" className={`${inputCls} pl-8`} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <select value={type} onChange={(e) => setType(e.target.value as AuditType)} className={sel}>
            {AUDIT_TYPES.map((t) => <option key={t.id} value={t.id} className="bg-[#0d1335]">{t.label}</option>)}
          </select>
          <select value={actor} onChange={(e) => setActor(e.target.value)} className={sel}>
            <option value="all" className="bg-[#0d1335]">Anyone</option>
            {people.map((a) => <option key={a.id} value={a.id} className="bg-[#0d1335]">{a.id === me.id ? `Me (${a.name})` : `${a.name} • ${ROLE_LABEL[a.role]}`}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as AuditSort)} className={`${sel} col-span-2 md:col-span-1`}>
            {AUDIT_SORTS.map((o) => <option key={o.id} value={o.id} className="bg-[#0d1335]">Sort: {o.label}</option>)}
          </select>
          <label className="text-[11px] text-white/50">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${sel} mt-1`} /></label>
          <label className="text-[11px] text-white/50">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${sel} mt-1`} /></label>
        </div>
        <div className="flex items-center justify-between text-xs text-white/50">
          <span>{total === null ? (busy ? "Loading…" : "") : `${total.toLocaleString("en-IN")} ${filtered ? "matching " : ""}entries`}</span>
          {(filtered || sort !== "new") && <button onClick={reset} className="text-neon-400 font-medium">Clear filters</button>}
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead><tr className="text-left text-[11px] text-white/50 border-b border-white/5">{["When", "By", "Action", "Amount", "Their balance before", "Their balance after"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {(rows ?? []).map((a) => {
              const amt = coinsMoved(a);
              return (
                <tr key={a.id} className="border-b border-white/5 last:border-0">
                  <td className="px-4 py-3 text-white/60 whitespace-nowrap">{new Date(a.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  <td className="px-4 py-3">{a.actor_name}</td>
                  <td className="px-4 py-3">{a.action}</td>
                  <td className={`px-4 py-3 font-semibold tabular-nums whitespace-nowrap ${amt === null ? "text-white/30" : amt >= 0 ? "text-neon-400" : "text-rose-300"}`}>{amt === null ? "—" : `${amt >= 0 ? "+" : "−"}${Math.abs(amt).toLocaleString("en-IN")}`}</td>
                  <td className="px-4 py-3 text-white/60 tabular-nums">{a.before}</td>
                  <td className="px-4 py-3 text-white/80 tabular-nums">{a.after}</td>
                </tr>
              );
            })}
            {rows && rows.length > 0 && movedTotal !== null && (
              <tr className="bg-white/[0.03]">
                <td colSpan={3} className="px-4 py-3 text-xs text-white/60">Coins moved in the {rows.length.toLocaleString("en-IN")} entries shown (Amount column; the balance columns are the receiver&apos;s, not the sender&apos;s)</td>
                <td className={`px-4 py-3 font-bold tabular-nums whitespace-nowrap ${movedTotal >= 0 ? "text-neon-400" : "text-rose-300"}`}>{movedTotal >= 0 ? "+" : "−"}{Math.abs(movedTotal).toLocaleString("en-IN")}</td>
                <td colSpan={2} />
              </tr>
            )}
            {rows && rows.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-white/50">{filtered ? "No entries match these filters." : "Nothing yet."}</td></tr>}
            {!rows && !err && <tr><td colSpan={6} className="px-4 py-10 text-center text-white/50">Loading…</td></tr>}
          </tbody>
        </table>
      </div>
      {err && <div className="text-xs text-rose-300 mt-3">{err}</div>}
      {rows && rows.length > 0 && (
        <div className="flex items-center justify-between gap-3 mt-3 text-xs text-white/50">
          <span>Showing {rows.length.toLocaleString("en-IN")}{total !== null ? ` of ${total.toLocaleString("en-IN")}` : ""}</span>
          {more ? (
            <button disabled={busy} onClick={() => load(rows.length)} className="btn-ghost rounded-xl px-4 py-2 text-sm">{busy ? "Loading…" : "Load more"}</button>
          ) : (
            <span>That&apos;s everything</span>
          )}
        </div>
      )}
    </>
  );
}

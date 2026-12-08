"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ShieldCheck, Save, RefreshCw, Users, Gamepad2, Sliders, Percent, QrCode, MessageCircle } from "lucide-react";
import { type Account, downline, ROLE_LABEL } from "../lib/hierarchy";
import { apiFetch, errText, supabase } from "../lib/supabase";
import type { AdminCtx, AdminPermissionsConfig, RolePermissions } from "./adminTypes";
import { DEFAULT_ROLE_PERMS, fmtDateTime } from "./adminTypes";
import { ConfirmDialog, exportRowsToCsv, PageHeader, SectionCard, StatCard, StatusBadge } from "./AdminUi";
import { OutcomeControlView } from "./OutcomeControlView";
import { RtpView } from "./RtpView";
import { JiliAdmin } from "./JiliAdmin";
import { AgentPaymentView } from "./AgentPaymentView";
import { SupportCard } from "./SupportCard";
import { PrivateTablesReport } from "./PrivateTablesReport";

const PERM_LABELS: { key: keyof RolePermissions; label: string; desc: string }[] = [
  { key: "canCreateAgent", label: "Create Agents", desc: "Can create new Agent accounts under their tree" },
  { key: "canCreatePlayer", label: "Create Players", desc: "Can create new Player accounts" },
  { key: "canApprovePayments", label: "Approve / Reject Payments", desc: "Can approve or reject deposit & withdrawal requests" },
  { key: "canAdjustBalance", label: "Adjust Balances", desc: "Can credit or deduct coins from downline wallets" },
  { key: "canViewReports", label: "View Financial Reports", desc: "Can access statements, P&L, turnover, and agent reports" },
  { key: "canManageLocks", label: "Manage Account Locks", desc: "Can freeze/unfreeze accounts and lock games" },
];

export function PermissionsView({
  me,
  accounts,
  onPermissionsSaved,
}: AdminCtx & { onPermissionsSaved: (cfg: AdminPermissionsConfig) => void }) {
  const [cfg, setCfg] = useState<AdminPermissionsConfig>({
    admin: DEFAULT_ROLE_PERMS.admin,
    agent: DEFAULT_ROLE_PERMS.agent,
    overrides: {},
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState("");

  const staff = useMemo(() => accounts.filter((a) => a.role === "admin" || a.role === "agent"), [accounts]);

  useEffect(() => {
    apiFetch("/api/admin-settings")
      .then((r) => r.json())
      .then((d) => {
        if (d?.permissions) setCfg(d.permissions);
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleRolePerm = (role: "admin" | "agent", key: keyof RolePermissions) => {
    setCfg((prev) => ({
      ...prev,
      [role]: { ...prev[role], [key]: !prev[role][key] },
    }));
  };

  const toggleOverride = (acc: Account, key: keyof RolePermissions) => {
    const roleBase = acc.role === "admin" ? cfg.admin : cfg.agent;
    const curVal = cfg.overrides[acc.id]?.[key] ?? roleBase[key];
    setCfg((prev) => ({
      ...prev,
      overrides: {
        ...prev.overrides,
        [acc.id]: { ...(prev.overrides[acc.id] || {}), [key]: !curVal },
      },
    }));
  };

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "permissions", ...cfg }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save permissions");
      setCfg(json.permissions);
      onPermissionsSaved(json.permissions);
      setFeedback({ ok: true, text: "Role permissions saved and logged in Admin Activity Logs." });
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  const selectedStaff = staff.find((s) => s.id === selectedStaffId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role & Account Permissions"
        subtitle="Control what Admins and Agents can access or modify. Every change is logged for security."
        right={
          me.role === "superadmin" && (
            <button
              onClick={() => setConfirmOpen(true)}
              disabled={saving || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition"
            >
              <Save size={14} /> Save Permissions
            </button>
          )
        }
      />

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.ok ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300" : "bg-rose-500/15 border-rose-500/30 text-rose-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {(["admin", "agent"] as const).map((role) => (
          <SectionCard
            key={role}
            title={`${ROLE_LABEL[role]} Default Permissions`}
            subtitle={`Applies to all ${ROLE_LABEL[role]} accounts unless overridden below`}
          >
            <div className="space-y-3">
              {PERM_LABELS.map((p) => {
                const enabled = cfg[role][p.key];
                return (
                  <label
                    key={p.key}
                    className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-blue-400/15 cursor-pointer hover:border-blue-400/35 transition"
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">{p.label}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{p.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={me.role !== "superadmin"}
                      checked={enabled}
                      onChange={() => toggleRolePerm(role, p.key)}
                      className="mt-1 h-4 w-4 accent-blue-500"
                    />
                  </label>
                );
              })}
            </div>
          </SectionCard>
        ))}
      </div>

      <SectionCard
        title="Individual Account Overrides"
        subtitle="Customize permissions for a specific Admin or Agent"
      >
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <select
            value={selectedStaffId}
            onChange={(e) => setSelectedStaffId(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400 min-w-[260px]"
          >
            <option value="">Select an Admin or Agent…</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code}) — {ROLE_LABEL[s.role]}
              </option>
            ))}
          </select>
          {selectedStaff && cfg.overrides[selectedStaff.id] && (
            <button
              type="button"
              onClick={() =>
                setCfg((prev) => {
                  const next = { ...prev.overrides };
                  delete next[selectedStaff.id];
                  return { ...prev, overrides: next };
                })
              }
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-300"
            >
              Reset to Role Defaults
            </button>
          )}
        </div>

        {selectedStaff ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {PERM_LABELS.map((p) => {
              const roleBase = selectedStaff.role === "admin" ? cfg.admin : cfg.agent;
              const val = cfg.overrides[selectedStaff.id]?.[p.key] ?? roleBase[p.key];
              return (
                <label
                  key={p.key}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#091029] border border-blue-400/15 cursor-pointer"
                >
                  <span className="text-sm font-medium text-white">{p.label}</span>
                  <input
                    type="checkbox"
                    disabled={me.role !== "superadmin"}
                    checked={val}
                    onChange={() => toggleOverride(selectedStaff, p.key)}
                    className="h-4 w-4 accent-blue-500"
                  />
                </label>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-400">Choose a staff member above to view or customize their individual permissions.</p>
        )}
      </SectionCard>

      <ConfirmDialog
        open={confirmOpen}
        title="Save Permission Changes?"
        message="Updated role and account permissions take effect immediately and will be recorded in Admin Activity Logs."
        confirmLabel="Save Permissions"
        busy={saving}
        onConfirm={save}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

export function GameManagementView({
  me,
  accounts,
  configSlot,
  initialTab = "config",
}: AdminCtx & { configSlot: React.ReactNode; initialTab?: "config" | "outcome" | "jili" }) {
  const [tab, setTab] = useState<"config" | "outcome" | "jili">(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Game Management"
        subtitle="Enable/disable games, manage stake limits, control outcomes, and configure JILI slots."
        right={
          <div className="flex gap-1.5 bg-[#0d1533] p-1 rounded-xl border border-blue-400/20">
            <button
              onClick={() => setTab("config")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "config" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Gamepad2 size={14} /> Game Config
            </button>
            <button
              onClick={() => setTab("outcome")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "outcome" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Sliders size={14} /> Win / Loss Control
            </button>
            <button
              onClick={() => setTab("jili")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "jili" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Gamepad2 size={14} /> JILI Games
            </button>
          </div>
        }
      />

      {tab === "config" && configSlot}
      {tab === "outcome" && <OutcomeControlView me={me} accounts={accounts} />}
      {tab === "jili" && <JiliAdmin />}
    </div>
  );
}

export function GameSettingsView({
  me,
  accounts,
  configSlot,
}: AdminCtx & { configSlot: React.ReactNode }) {
  const [tab, setTab] = useState<"rtp" | "config" | "outcome">("rtp");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Game Settings"
        subtitle="Configure Return-To-Player (RTP) percentages, game limits, and outcome rules."
        right={
          <div className="flex gap-1.5 bg-[#0d1533] p-1 rounded-xl border border-blue-400/20">
            <button
              onClick={() => setTab("rtp")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "rtp" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Percent size={14} /> RTP Settings
            </button>
            <button
              onClick={() => setTab("config")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "config" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Gamepad2 size={14} /> Game Config
            </button>
            <button
              onClick={() => setTab("outcome")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "outcome" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <Sliders size={14} /> Outcome Control
            </button>
          </div>
        }
      />
      {tab === "rtp" && <RtpView />}
      {tab === "config" && configSlot}
      {tab === "outcome" && <OutcomeControlView me={me} accounts={accounts} />}
    </div>
  );
}

export function SystemSettingsView({ me }: AdminCtx) {
  const [tab, setTab] = useState<"upi" | "whatsapp">("upi");
  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings"
        subtitle="Manage deposit UPI / QR payment details and player support WhatsApp desk."
        right={
          <div className="flex gap-1.5 bg-[#0d1533] p-1 rounded-xl border border-blue-400/20">
            <button
              onClick={() => setTab("upi")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === "upi" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              <QrCode size={14} /> UPI &amp; QR Code
            </button>
            {(me.role === "superadmin" || me.role === "admin") && (
              <button
                onClick={() => setTab("whatsapp")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  tab === "whatsapp" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
                }`}
              >
                <MessageCircle size={14} /> WhatsApp Desk
              </button>
            )}
          </div>
        }
      />
      {tab === "upi" && <AgentPaymentView me={me} />}
      {tab === "whatsapp" && (me.role === "superadmin" || me.role === "admin") && (
        <div className="max-w-4xl">
          <SupportCard me={me} />
        </div>
      )}
    </div>
  );
}

export function LiveGamesView({ me, accounts, botsSlot, onOpenDetails }: AdminCtx & { botsSlot?: React.ReactNode }) {
  const [onlineUsers, setOnlineUsers] = useState<{ user_id: string; seen_at: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const visibleIds = useMemo(() => {
    if (me.role === "superadmin") return null;
    return new Set(downline(accounts, me.id).map((a) => a.id));
  }, [accounts, me]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const load = async () => {
    setLoading(true);
    const cutoff = new Date(Date.now() - 45_000).toISOString();
    const { data } = await supabase().from("presence").select("user_id,seen_at").gte("seen_at", cutoff).order("seen_at", { ascending: false });
    if (data) {
      const rows = (data as { user_id: string; seen_at: string }[]).filter((r) => !visibleIds || visibleIds.has(r.user_id));
      setOnlineUsers(rows);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Games & Online Activity"
        subtitle="Real-time view of players currently active on the platform and automated table bots."
        right={
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Online Right Now" value={onlineUsers.length} hint="Players active in the last 45 seconds" icon={<Users size={20} />} tone="green" />
        <StatCard label="Total Accounts" value={visibleIds ? visibleIds.size : accounts.length} hint="Accounts in your network" icon={<ShieldCheck size={20} />} tone="blue" />
        <StatCard label="Status" value="Live" hint="Auto-refreshes every 15 seconds" icon={<Gamepad2 size={20} />} tone="blue" />
      </div>

      <SectionCard title="Currently Online Accounts" subtitle="Click any player to inspect their wallet, bets, and restrictions">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                <th className="py-3 pr-3">Account</th>
                <th className="py-3 px-3">Role</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 pl-3 text-right">Last Heartbeat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-400/10">
              {onlineUsers.map((u) => {
                const acc = accMap.get(u.user_id);
                return (
                  <tr key={u.user_id} className="hover:bg-white/[0.03]">
                    <td className="py-3 pr-3">
                      {acc ? (
                        <button onClick={() => onOpenDetails(acc)} className="text-left hover:underline font-semibold text-white">
                          {acc.name} <span className="text-xs text-slate-400 font-normal">({acc.code})</span>
                        </button>
                      ) : (
                        <span className="text-slate-400 text-xs">{u.user_id}</span>
                      )}
                    </td>
                    <td className="py-3 px-3">{acc ? ROLE_LABEL[acc.role] : "—"}</td>
                    <td className="py-3 px-3">
                      <StatusBadge tone="green">Online</StatusBadge>
                    </td>
                    <td className="py-3 pl-3 text-right text-xs text-slate-400">{fmtDateTime(u.seen_at)}</td>
                  </tr>
                );
              })}
              {!loading && onlineUsers.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    No users currently online.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {me.role === "superadmin" && botsSlot}
    </div>
  );
}

export function PrivateTablesPageView() {
  const [range, setRange] = useState<"all" | "today" | "7days" | "30days">("all");
  const [reloadKey, setReloadKey] = useState(0);

  const bounds = useMemo(() => {
    const now = new Date();
    if (range === "today") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { start };
    }
    if (range === "7days") {
      return { start: new Date(Date.now() - 7 * 86400_000) };
    }
    if (range === "30days") {
      return { start: new Date(Date.now() - 30 * 86400_000) };
    }
    return {};
  }, [range]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Private Tables & Commissions"
        subtitle="Separate Tables, Transaction Statement, and Commission Statement with table-wise entry fees, rounds, players, and payouts."
        right={
          <div className="flex items-center gap-2">
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as "all" | "today" | "7days" | "30days")}
              className="px-3.5 py-2 rounded-xl bg-[#0d1533] border border-blue-400/20 text-xs text-white outline-none"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="7days">Last 7 Days</option>
              <option value="30days">Last 30 Days</option>
            </select>
            <button
              onClick={() => setReloadKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      />

      <SectionCard>
        <PrivateTablesReport
          bounds={bounds}
          reloadKey={reloadKey}
          exportToCSV={exportRowsToCsv}
          fmtDate={fmtDateTime}
        />
      </SectionCard>
    </div>
  );
}

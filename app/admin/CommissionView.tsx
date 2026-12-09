"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Percent,
  Coins,
  CheckCircle2,
  Save,
  RefreshCw,
  DollarSign,
  Search,
  Trophy,
  Eye,
  Printer,
  History,
  ShieldAlert,
  X,
  Lock,
} from "lucide-react";
import { type Account, downline, ROLE_LABEL } from "../lib/hierarchy";
import { apiFetch, errText } from "../lib/supabase";
import type { AdminCtx } from "./adminTypes";
import { fmtDateTime, fmtINR } from "./adminTypes";
import { ConfirmDialog, CsvButton, exportRowsToCsv, PageHeader, SectionCard, StatCard, StatusBadge } from "./AdminUi";

interface CommissionSettings {
  game_rates: { "teen-patti": number; rummy13: number; rummy21: number };
  private_table_fee_mode: "fixed" | "percent";
  private_table_fee_value: number;
  private_table_admin_share_pct: number;
  turnover_commission_enabled: boolean;
}

interface AdminWalletRow {
  admin_id: string;
  teen_patti_earned: number;
  rummy13_earned: number;
  rummy21_earned: number;
  private_table_earned: number;
  total_earned: number;
  total_paid: number;
  payable_balance: number;
}

interface GameParticipant {
  playerId: string;
  playerName: string;
  playerCode: string;
  adminId: string;
  adminName: string;
  adminCode: string;
  adminRole: string;
  contribution: number;
}

interface AdminDistribution {
  adminId: string;
  adminName: string;
  adminCode: string;
  role: string;
  contribution: number;
  sharePct: number;
  commissionAmount: number;
}

interface GameCommissionTx {
  id: string;
  tx_ref: string;
  game_id: string;
  game_type: "teen-patti" | "rummy13" | "rummy21";
  table_id: string | null;
  table_code: string | null;
  total_pot: number;
  commission_rate: number;
  total_commission: number;
  winner_id: string | null;
  winner_name: string | null;
  gross_payout: number;
  net_payout: number;
  status: "settled" | "cancelled" | "refunded";
  participants: GameParticipant[];
  admin_distributions: AdminDistribution[];
  rate_captured_at: string;
  created_at: string;
}

interface PrivateTableFeeRow {
  id: number;
  tx_ref: string;
  table_id: string;
  table_code: string | null;
  game_type: string;
  creator_id: string | null;
  creator_name: string | null;
  creator_code: string | null;
  fee_mode: "fixed" | "percent";
  fee_rate_or_amount: number;
  fee_amount: number;
  status: "collected" | "refunded" | "cancelled";
  platform_account: string;
  note: string | null;
  created_at: string;
}

interface PayoutRow {
  id: number;
  payout_ref: string;
  recipient_id: string;
  recipient_name: string;
  recipient_code: string;
  recipient_role: string;
  amount: number;
  previous_payable: number;
  remaining_payable: number;
  credited_to_wallet: boolean;
  note: string | null;
  status: string;
  paid_by_name: string | null;
  created_at: string;
}

interface RateHistoryRow {
  id: number;
  setting_type: string;
  game_key: string | null;
  old_value: string | null;
  new_value: string | null;
  changed_by_name: string | null;
  created_at: string;
}

const GAME_NAMES: Record<string, string> = {
  "teen-patti": "Teen Patti",
  rummy13: "Rummy 13 Cards",
  rummy21: "Rummy 21 Cards",
};

export function CommissionView({
  me,
  accounts,
  reload,
  mode,
}: AdminCtx & { mode: "statement" | "settings" }) {
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [settings, setSettings] = useState<CommissionSettings>({
    game_rates: { "teen-patti": 10, rummy13: 10, rummy21: 10 },
    private_table_fee_mode: "fixed",
    private_table_fee_value: 50,
    private_table_admin_share_pct: 0,
    turnover_commission_enabled: false,
  });
  const [rateHistory, setRateHistory] = useState<RateHistoryRow[]>([]);
  const [wallets, setWallets] = useState<AdminWalletRow[]>([]);
  const [gameTxns, setGameTxns] = useState<GameCommissionTx[]>([]);
  const [privateFees, setPrivateFees] = useState<PrivateTableFeeRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Statement sub-tabs
  const [subTab, setSubTab] = useState<"overview" | "games" | "private_fees" | "payouts">("overview");

  // Filters for Game History & Breakdown
  const [q, setQ] = useState("");
  const [gameFilter, setGameFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [periodFilter, setPeriodFilter] = useState<"all" | "daily" | "weekly" | "monthly">("all");

  // Detail & Payout Modals
  const [selectedTx, setSelectedTx] = useState<GameCommissionTx | null>(null);
  const [payTarget, setPayTarget] = useState<{ acc: Account; payable: number } | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payNote, setPayNote] = useState("");
  const [creditWallet, setCreditWallet] = useState(true);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const staffList = useMemo(() => {
    const visible = me.role === "superadmin" ? accounts : [me, ...downline(accounts, me.id)];
    return visible.filter((a) => a.role === "admin" || a.role === "agent");
  }, [accounts, me]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch("/api/commission");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load commission data");
      setMigrationRequired(Boolean(data.migrationRequired));
      if (data.settings) setSettings(data.settings);
      setRateHistory(data.rateHistory || []);
      setWallets(data.wallets || []);
      setGameTxns(data.gameTransactions || []);
      setPrivateFees(data.privateTableFees || []);
      setPayouts(data.payouts || []);
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const periodStart = useMemo(() => {
    const now = Date.now();
    if (periodFilter === "daily") return now - 86_400_000;
    if (periodFilter === "weekly") return now - 7 * 86_400_000;
    if (periodFilter === "monthly") return now - 30 * 86_400_000;
    return 0;
  }, [periodFilter]);

  const filteredGameTxns = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return gameTxns.filter((tx) => {
      if (periodStart && new Date(tx.created_at).getTime() < periodStart) return false;
      if (gameFilter !== "all" && tx.game_type !== gameFilter) return false;
      if (statusFilter !== "all" && tx.status !== statusFilter) return false;
      if (staffFilter !== "all" && !tx.admin_distributions.some((d) => d.adminId === staffFilter)) return false;
      if (!needle) return true;
      return (
        tx.game_id.toLowerCase().includes(needle) ||
        tx.tx_ref.toLowerCase().includes(needle) ||
        (tx.table_code || "").toLowerCase().includes(needle) ||
        (tx.winner_name || "").toLowerCase().includes(needle) ||
        tx.participants.some(
          (p) =>
            p.playerName.toLowerCase().includes(needle) ||
            p.playerCode.toLowerCase().includes(needle) ||
            p.adminName.toLowerCase().includes(needle)
        )
      );
    });
  }, [gameTxns, periodStart, gameFilter, statusFilter, staffFilter, q]);

  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.admin_id, w])), [wallets]);

  const staffBreakdown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return staffList
      .filter((a) => (staffFilter === "all" ? true : a.id === staffFilter))
      .filter((a) => (!needle ? true : a.name.toLowerCase().includes(needle) || a.code.toLowerCase().includes(needle)))
      .map((acc) => {
        const w = walletMap.get(acc.id);
        const dlPlayers = downline(accounts, acc.id).filter((d) => d.role === "player").length;
        const tp = Number(w?.teen_patti_earned || 0);
        const r13 = Number(w?.rummy13_earned || 0);
        const r21 = Number(w?.rummy21_earned || 0);
        const pt = Number(w?.private_table_earned || 0);
        const totalGame = tp + r13 + r21;
        const totalEarned = Number(w?.total_earned || totalGame + pt);
        const totalPaid = Number(w?.total_paid || 0);
        const payable = Number(w?.payable_balance || Math.max(0, totalEarned - totalPaid));
        return { acc, dlPlayers, tp, r13, r21, pt, totalGame, totalEarned, totalPaid, payable };
      });
  }, [staffList, walletMap, accounts, staffFilter, q]);

  const summary = useMemo(() => {
    const settled = gameTxns.filter((t) => t.status === "settled" && (!periodStart || new Date(t.created_at).getTime() >= periodStart));
    const tpComm = settled.filter((t) => t.game_type === "teen-patti").reduce((s, t) => s + Number(t.total_commission || 0), 0);
    const r13Comm = settled.filter((t) => t.game_type === "rummy13").reduce((s, t) => s + Number(t.total_commission || 0), 0);
    const r21Comm = settled.filter((t) => t.game_type === "rummy21").reduce((s, t) => s + Number(t.total_commission || 0), 0);
    const totalGameComm = tpComm + r13Comm + r21Comm;
    const totalPrivateFees = privateFees
      .filter((f) => f.status === "collected" && (!periodStart || new Date(f.created_at).getTime() >= periodStart))
      .reduce((s, f) => s + Number(f.fee_amount || 0), 0);
    const totalPaid = wallets.reduce((s, w) => s + Number(w.total_paid || 0), 0);
    const totalPayable = wallets.reduce((s, w) => s + Number(w.payable_balance || 0), 0);
    return {
      tpComm,
      r13Comm,
      r21Comm,
      totalGameComm,
      totalPrivateFees,
      totalPaid,
      totalPayable,
      completedGames: settled.length,
    };
  }, [gameTxns, privateFees, wallets, periodStart]);

  const saveSettings = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/commission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_settings", ...settings }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save settings");
      setFeedback({ ok: true, text: "Commission & Private Table Fee settings saved. Applies to all new games and tables." });
      await loadAll();
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setSaving(false);
      setConfirmSaveOpen(false);
    }
  };

  const submitPayout = async () => {
    if (!payTarget) return;
    const amt = Math.round(Number(payAmt) || 0);
    if (amt <= 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const idempotencyKey = `PAY-${payTarget.acc.id}-${amt}-${Date.now()}`;
      const res = await apiFetch("/api/commission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pay_commission",
          recipientId: payTarget.acc.id,
          amount: amt,
          creditWallet,
          note: payNote.trim() || "Commission settlement",
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to process commission payout");
      setFeedback({
        ok: true,
        text: `Paid ${fmtINR(amt)} to ${payTarget.acc.name} (${payTarget.acc.code}). Ref: ${json.payout_ref}. Remaining payable: ${fmtINR(json.remaining_payable ?? 0)}.`,
      });
      setPayTarget(null);
      setPayAmt("");
      setPayNote("");
      await Promise.all([loadAll(), reload()]);
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === "statement" ? "Commission Statement & Payouts" : "Commission & Private Table Settings"}
        subtitle={
          mode === "statement"
            ? "Proportionate Admin Distribution (Teen Patti, Rummy 13 & Rummy 21), separate Private Table Fees, and atomic Payout Records."
            : "Configure game-wise commission rates, Private Table charging rules, and view rate change history."
        }
        right={
          <div className="flex flex-wrap items-center gap-2">
            {mode === "statement" && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
                >
                  <Printer size={14} /> Print / PDF
                </button>
                <CsvButton
                  disabled={staffBreakdown.length === 0 && filteredGameTxns.length === 0}
                  onClick={() => {
                    if (subTab === "games") {
                      exportRowsToCsv(
                        "game_commission_history",
                        filteredGameTxns.map((t) => ({
                          "Tx Ref": t.tx_ref,
                          "Game ID": t.game_id,
                          Game: GAME_NAMES[t.game_type] || t.game_type,
                          "Table Code": t.table_code || "Public",
                          "Eligible Pot": t.total_pot,
                          "Rate %": t.commission_rate,
                          Commission: t.total_commission,
                          Winner: t.winner_name || "",
                          "Gross Payout": t.gross_payout,
                          "Net Payout": t.net_payout,
                          Status: t.status,
                          Date: fmtDateTime(t.created_at),
                        }))
                      );
                    } else if (subTab === "private_fees") {
                      exportRowsToCsv(
                        "private_table_fees",
                        privateFees.map((f) => ({
                          "Tx Ref": f.tx_ref,
                          "Table ID": f.table_id,
                          Code: f.table_code || "",
                          Game: f.game_type,
                          Creator: f.creator_name || "",
                          Mode: f.fee_mode,
                          "Fee Amount": f.fee_amount,
                          Status: f.status,
                          Date: fmtDateTime(f.created_at),
                        }))
                      );
                    } else {
                      exportRowsToCsv(
                        "admin_commission_breakdown",
                        staffBreakdown.map((r) => ({
                          Name: r.acc.name,
                          Code: r.acc.code,
                          Role: ROLE_LABEL[r.acc.role],
                          "Downline Players": r.dlPlayers,
                          "Teen Patti": r.tp,
                          "Rummy 13": r.r13,
                          "Rummy 21": r.r21,
                          "Total Game Comm": r.totalGame,
                          "Private Table Share": r.pt,
                          "Total Earned": r.totalEarned,
                          "Total Paid": r.totalPaid,
                          "Payable Balance": r.payable,
                        }))
                      );
                    }
                  }}
                />
              </>
            )}
            <button
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </div>
        }
      />

      {migrationRequired && (
        <div className="rounded-xl px-4 py-3 text-sm border bg-amber-500/15 border-amber-500/35 text-amber-200 flex items-center gap-2.5">
          <ShieldAlert size={18} className="shrink-0 text-amber-400" />
          <span>
            Database migration <code>132_commission_accounting.sql</code> has not been applied yet in Supabase. Run it in your Supabase SQL Editor to activate live triggers &amp; ledgers.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            feedback.ok ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300" : "bg-rose-500/15 border-rose-500/30 text-rose-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Summary Cards (Part 5) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Game Commission" value={fmtINR(summary.totalGameComm)} hint="Teen Patti + Rummy 13 + Rummy 21" icon={<Coins size={20} />} tone="blue" />
        <StatCard label="Teen Patti Commission" value={fmtINR(summary.tpComm)} hint={`Current rate: ${settings.game_rates["teen-patti"]}%`} icon={<Percent size={20} />} tone="blue" />
        <StatCard label="Rummy 13 Commission" value={fmtINR(summary.r13Comm)} hint={`Current rate: ${settings.game_rates.rummy13}%`} icon={<Percent size={20} />} tone="blue" />
        <StatCard label="Rummy 21 Commission" value={fmtINR(summary.r21Comm)} hint={`Current rate: ${settings.game_rates.rummy21}%`} icon={<Percent size={20} />} tone="blue" />
        <StatCard
          label="Total Private Table Fees"
          value={fmtINR(summary.totalPrivateFees)}
          hint={`Separate category (${settings.private_table_fee_mode === "fixed" ? fmtINR(settings.private_table_fee_value) + "/table" : settings.private_table_fee_value + "%"})`}
          icon={<Lock size={20} />}
          tone="green"
        />
        <StatCard label="Total Commission Paid" value={fmtINR(summary.totalPaid)} hint="Settled payouts to Admins & Agents" icon={<CheckCircle2 size={20} />} tone="slate" />
        <StatCard label="Total Payable Commission" value={fmtINR(summary.totalPayable)} hint="Pending commission owed to staff" icon={<DollarSign size={20} />} tone={summary.totalPayable > 0 ? "amber" : "green"} />
        <StatCard label="Total Completed Games" value={summary.completedGames.toLocaleString("en-IN")} hint="Settled commissionable games" icon={<Trophy size={20} />} tone="blue" />
      </div>

      {mode === "settings" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard
              title="Game Commission Rates (%)"
              subtitle="Captured at game start; changes apply only to new games, never historical transactions."
              right={
                me.role === "superadmin" && (
                  <button
                    onClick={() => setConfirmSaveOpen(true)}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition"
                  >
                    <Save size={14} /> Save Settings
                  </button>
                )
              }
            >
              <div className="space-y-3">
                {(["teen-patti", "rummy13", "rummy21"] as const).map((g) => (
                  <div key={g} className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-blue-400/15">
                    <div>
                      <div className="text-sm font-semibold text-white">{GAME_NAMES[g]}</div>
                      <div className="text-xs text-slate-400">Proportionate Admin Distribution (Default: 10%)</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="50"
                        disabled={me.role !== "superadmin"}
                        value={settings.game_rates[g] ?? 10}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            game_rates: { ...s.game_rates, [g]: Number(e.target.value) },
                          }))
                        }
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-[#060b1d] border border-blue-400/25 text-right text-sm font-semibold text-white outline-none focus:border-blue-400"
                      />
                      <span className="text-xs text-slate-400">%</span>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard
              title="Private Table Fee Configuration"
              subtitle="Separate accounting category credited to Super Admin platform revenue. Charged once when table starts."
            >
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Charging Method (One method active at a time)</label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={me.role !== "superadmin"}
                      onClick={() => setSettings((s) => ({ ...s, private_table_fee_mode: "fixed" }))}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                        settings.private_table_fee_mode === "fixed"
                          ? "bg-blue-600/25 border-blue-400 text-white"
                          : "bg-[#091029] border-blue-400/15 text-slate-300"
                      }`}
                    >
                      Fixed Fee per Table (₹)
                    </button>
                    <button
                      type="button"
                      disabled={me.role !== "superadmin"}
                      onClick={() => setSettings((s) => ({ ...s, private_table_fee_mode: "percent" }))}
                      className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                        settings.private_table_fee_mode === "percent"
                          ? "bg-blue-600/25 border-blue-400 text-white"
                          : "bg-[#091029] border-blue-400/15 text-slate-300"
                      }`}
                    >
                      Percentage-Based Fee (%)
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-blue-400/15">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {settings.private_table_fee_mode === "fixed" ? "Fixed Table Creation Fee (₹)" : "Private Table Fee (%)"}
                    </div>
                    <div className="text-xs text-slate-400">
                      {settings.private_table_fee_mode === "fixed" ? "Collected once from table creator when started" : "Percentage of base stake"}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    disabled={me.role !== "superadmin"}
                    value={settings.private_table_fee_value}
                    onChange={(e) => setSettings((s) => ({ ...s, private_table_fee_value: Number(e.target.value) }))}
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-[#060b1d] border border-blue-400/25 text-right text-sm font-semibold text-white outline-none focus:border-blue-400"
                  />
                </div>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-blue-400/15 cursor-pointer">
                  <div>
                    <div className="text-sm font-semibold text-white">Separate Downline Turnover Commission</div>
                    <div className="text-xs text-slate-400">Keep legacy turnover commission strictly separate from game commission</div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={me.role !== "superadmin"}
                    checked={settings.turnover_commission_enabled}
                    onChange={(e) => setSettings((s) => ({ ...s, turnover_commission_enabled: e.target.checked }))}
                    className="h-4 w-4 accent-blue-500"
                  />
                </label>
              </div>
            </SectionCard>
          </div>

          <SectionCard title="Rate & Setting Change History" subtitle="Immutable audit trail of all commission setting updates">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                    <th className="py-2.5 pr-3">Setting</th>
                    <th className="py-2.5 px-3">Game / Scope</th>
                    <th className="py-2.5 px-3">Previous Value</th>
                    <th className="py-2.5 px-3">New Value</th>
                    <th className="py-2.5 px-3">Changed By</th>
                    <th className="py-2.5 pl-3 text-right">Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-400/10">
                  {rateHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 pr-3 font-medium text-white">{h.setting_type}</td>
                      <td className="py-2.5 px-3 text-slate-300">{h.game_key || "—"}</td>
                      <td className="py-2.5 px-3 text-rose-300 font-mono text-xs">{h.old_value}</td>
                      <td className="py-2.5 px-3 text-emerald-300 font-mono text-xs">{h.new_value}</td>
                      <td className="py-2.5 px-3 text-slate-300 text-xs">{h.changed_by_name}</td>
                      <td className="py-2.5 pl-3 text-right text-xs text-slate-400 whitespace-nowrap">{fmtDateTime(h.created_at)}</td>
                    </tr>
                  ))}
                  {rateHistory.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No rate changes recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      ) : (
        <>
          {/* Statement Sub-Navigation + Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5 bg-[#0d1533] p-1 rounded-xl border border-blue-400/20">
              {[
                { id: "overview", label: "Admin & Agent Breakdown" },
                { id: "games", label: `Game Commission History (${filteredGameTxns.length})` },
                { id: "private_fees", label: `Private Table Fees (${privateFees.length})` },
                { id: "payouts", label: `Commission Payouts (${payouts.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id as typeof subTab)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
                    subTab === t.id ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)}
                className="px-3 py-2 rounded-xl bg-[#0d1533] border border-blue-400/20 text-xs text-white outline-none"
              >
                <option value="all">All Time</option>
                <option value="daily">Daily (24h)</option>
                <option value="weekly">Weekly (7d)</option>
                <option value="monthly">Monthly (30d)</option>
              </select>
            </div>
          </div>

          {/* Search & Multi-Filters Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Game ID, Tx Ref, Admin, Agent, or Player…"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0d1533] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>
            {subTab === "games" && (
              <>
                <select
                  value={gameFilter}
                  onChange={(e) => setGameFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#0d1533] border border-blue-400/20 text-xs text-white outline-none"
                >
                  <option value="all">All Games</option>
                  <option value="teen-patti">Teen Patti</option>
                  <option value="rummy13">Rummy 13 Cards</option>
                  <option value="rummy21">Rummy 21 Cards</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#0d1533] border border-blue-400/20 text-xs text-white outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="settled">Settled</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="refunded">Refunded</option>
                </select>
              </>
            )}
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[#0d1533] border border-blue-400/20 text-xs text-white outline-none"
            >
              <option value="all">All Admins &amp; Agents</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>

          {/* SUBTAB 1: Admin & Agent Breakdown (Part 6) */}
          {subTab === "overview" && (
            <SectionCard
              title="Admin & Agent Commission Breakdown"
              subtitle="Game commission distributed strictly from participating players' eligible contributions. Private Table Fees are tracked separately."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                      <th className="py-3 pr-3">Admin / Agent</th>
                      <th className="py-3 px-2">Role</th>
                      <th className="py-3 px-2 text-right">Players</th>
                      <th className="py-3 px-2 text-right">Teen Patti</th>
                      <th className="py-3 px-2 text-right">Rummy 13</th>
                      <th className="py-3 px-2 text-right">Rummy 21</th>
                      <th className="py-3 px-2 text-right">Game Comm.</th>
                      <th className="py-3 px-2 text-right">Private Share</th>
                      <th className="py-3 px-2 text-right">Total Earned</th>
                      <th className="py-3 px-2 text-right">Total Paid</th>
                      <th className="py-3 px-2 text-right">Payable</th>
                      {me.role === "superadmin" && <th className="py-3 pl-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {staffBreakdown.map((r) => (
                      <tr key={r.acc.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-white">{r.acc.name}</div>
                          <div className="text-xs text-slate-400">{r.acc.code}</div>
                        </td>
                        <td className="py-3 px-2">
                          <StatusBadge tone={r.acc.role === "admin" ? "blue" : "gray"}>{ROLE_LABEL[r.acc.role]}</StatusBadge>
                        </td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-200">{r.dlPlayers}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-200">{fmtINR(r.tp)}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-200">{fmtINR(r.r13)}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-200">{fmtINR(r.r21)}</td>
                        <td className="py-3 px-2 text-right tabular-nums font-semibold text-blue-300">{fmtINR(r.totalGame)}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-300">{fmtINR(r.pt)}</td>
                        <td className="py-3 px-2 text-right tabular-nums font-semibold text-emerald-400">{fmtINR(r.totalEarned)}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-300">{fmtINR(r.totalPaid)}</td>
                        <td className="py-3 px-2 text-right tabular-nums font-bold text-amber-300">{fmtINR(r.payable)}</td>
                        {me.role === "superadmin" && (
                          <td className="py-3 pl-3 text-right">
                            <button
                              disabled={r.payable <= 0}
                              onClick={() => {
                                setPayTarget({ acc: r.acc, payable: r.payable });
                                setPayAmt(String(r.payable));
                                setPayNote("Commission settlement");
                              }}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/30 disabled:opacity-35"
                            >
                              Pay
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {!loading && staffBreakdown.length === 0 && (
                      <tr>
                        <td colSpan={12} className="py-8 text-center text-slate-400">
                          No Admin or Agent commission records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* SUBTAB 2: Individual Game Commission History (Part 7) */}
          {subTab === "games" && (
            <SectionCard
              title="Individual Game Commission History"
              subtitle="Click any game transaction to inspect participating players, contributions, formula, and exact admin distribution."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                      <th className="py-3 pr-3">Tx Ref / Game ID</th>
                      <th className="py-3 px-2">Game</th>
                      <th className="py-3 px-2">Table</th>
                      <th className="py-3 px-2 text-right">Eligible Pot</th>
                      <th className="py-3 px-2 text-right">Rate</th>
                      <th className="py-3 px-2 text-right">Commission</th>
                      <th className="py-3 px-2">Winner</th>
                      <th className="py-3 px-2 text-right">Net Payout</th>
                      <th className="py-3 px-2">Status</th>
                      <th className="py-3 pl-2 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {filteredGameTxns.map((tx) => (
                      <tr key={tx.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3">
                          <div className="font-mono text-xs font-semibold text-white">{tx.tx_ref}</div>
                          <div className="font-mono text-[11px] text-slate-400 truncate max-w-[160px]">{tx.game_id}</div>
                        </td>
                        <td className="py-3 px-2 text-slate-200 whitespace-nowrap">{GAME_NAMES[tx.game_type] || tx.game_type}</td>
                        <td className="py-3 px-2 text-xs text-slate-300">{tx.table_code ? `Private (${tx.table_code})` : "Public"}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-white">{fmtINR(tx.total_pot)}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-blue-300">{tx.commission_rate}%</td>
                        <td className="py-3 px-2 text-right tabular-nums font-semibold text-emerald-400">{fmtINR(tx.total_commission)}</td>
                        <td className="py-3 px-2 text-xs text-slate-200">{tx.winner_name || "—"}</td>
                        <td className="py-3 px-2 text-right tabular-nums text-slate-200">{fmtINR(tx.net_payout)}</td>
                        <td className="py-3 px-2">
                          <StatusBadge tone={tx.status === "settled" ? "green" : tx.status === "refunded" ? "amber" : "red"}>
                            {tx.status}
                          </StatusBadge>
                        </td>
                        <td className="py-3 pl-2 text-right">
                          <button
                            onClick={() => setSelectedTx(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-400/25"
                          >
                            <Eye size={13} /> Breakdown
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!loading && filteredGameTxns.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-slate-400">
                          No completed game commission transactions found for these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* SUBTAB 3: Separate Private Table Fees Ledger (Part 4) */}
          {subTab === "private_fees" && (
            <SectionCard
              title="Private Table Fee Ledger (Separate Platform Revenue)"
              subtitle="Charged once per started private table from the creator. Never mixed with the 10% game commission."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                      <th className="py-3 pr-3">Tx Ref</th>
                      <th className="py-3 px-2">Table Code</th>
                      <th className="py-3 px-2">Game</th>
                      <th className="py-3 px-2">Table Creator</th>
                      <th className="py-3 px-2">Method</th>
                      <th className="py-3 px-2 text-right">Fee Amount</th>
                      <th className="py-3 px-2">Status</th>
                      <th className="py-3 pl-2 text-right">Date &amp; Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {privateFees.map((f) => (
                      <tr key={f.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3 font-mono text-xs text-white">{f.tx_ref}</td>
                        <td className="py-3 px-2 font-mono text-xs text-blue-300">{f.table_code || f.table_id.slice(0, 8)}</td>
                        <td className="py-3 px-2 text-slate-200">{GAME_NAMES[f.game_type] || f.game_type}</td>
                        <td className="py-3 px-2">
                          <div className="font-medium text-white">{f.creator_name || "—"}</div>
                          <div className="text-xs text-slate-400">{f.creator_code || ""}</div>
                        </td>
                        <td className="py-3 px-2 text-xs text-slate-300">
                          {f.fee_mode === "fixed" ? "Fixed" : `${f.fee_rate_or_amount}%`}
                        </td>
                        <td className="py-3 px-2 text-right font-semibold text-emerald-400 tabular-nums">{fmtINR(f.fee_amount)}</td>
                        <td className="py-3 px-2">
                          <StatusBadge tone={f.status === "collected" ? "green" : f.status === "refunded" ? "amber" : "red"}>
                            {f.status}
                          </StatusBadge>
                        </td>
                        <td className="py-3 pl-2 text-right text-xs text-slate-400 whitespace-nowrap">{fmtDateTime(f.created_at)}</td>
                      </tr>
                    ))}
                    {!loading && privateFees.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400">
                          No private table start fees recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* SUBTAB 4: Commission Payment Records (Part 9) */}
          {subTab === "payouts" && (
            <SectionCard title="Commission Payment Records" subtitle="Complete immutable log of commission payouts to Admins and Agents">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                      <th className="py-3 pr-3">Payout Ref</th>
                      <th className="py-3 px-2">Recipient</th>
                      <th className="py-3 px-2 text-right">Amount Paid</th>
                      <th className="py-3 px-2 text-right">Previous Payable</th>
                      <th className="py-3 px-2 text-right">Remaining</th>
                      <th className="py-3 px-2">Wallet Credited</th>
                      <th className="py-3 px-2">Status</th>
                      <th className="py-3 px-2">Paid By</th>
                      <th className="py-3 pl-2 text-right">Date &amp; Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {payouts.map((p) => (
                      <tr key={p.id} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3 font-mono text-xs text-white">{p.payout_ref}</td>
                        <td className="py-3 px-2">
                          <div className="font-semibold text-white">{p.recipient_name}</div>
                          <div className="text-xs text-slate-400">{p.recipient_code} • {p.recipient_role}</div>
                        </td>
                        <td className="py-3 px-2 text-right font-bold text-emerald-400 tabular-nums">{fmtINR(p.amount)}</td>
                        <td className="py-3 px-2 text-right text-slate-300 tabular-nums">{fmtINR(p.previous_payable)}</td>
                        <td className="py-3 px-2 text-right text-amber-300 tabular-nums">{fmtINR(p.remaining_payable)}</td>
                        <td className="py-3 px-2 text-xs text-slate-300">{p.credited_to_wallet ? "Yes" : "Offline"}</td>
                        <td className="py-3 px-2">
                          <StatusBadge tone="green">{p.status}</StatusBadge>
                        </td>
                        <td className="py-3 px-2 text-xs text-slate-300">{p.paid_by_name || "Super Admin"}</td>
                        <td className="py-3 pl-2 text-right text-xs text-slate-400 whitespace-nowrap">{fmtDateTime(p.created_at)}</td>
                      </tr>
                    ))}
                    {!loading && payouts.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-400">
                          No commission payouts recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </>
      )}

      {/* Game Commission Breakdown Modal (Part 7) */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm grid place-items-center p-4" onClick={() => setSelectedTx(null)}>
          <div
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-[#0d1533] border border-blue-400/25 p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-blue-400/15 pb-3">
              <div>
                <div className="text-xs font-mono text-blue-300">{selectedTx.tx_ref} • {selectedTx.game_id}</div>
                <h3 className="text-lg font-bold text-white mt-0.5">
                  {GAME_NAMES[selectedTx.game_type] || selectedTx.game_type} Commission Breakdown
                </h3>
                <div className="text-xs text-slate-400 mt-0.5">{fmtDateTime(selectedTx.created_at)}</div>
              </div>
              <button onClick={() => setSelectedTx(null)} className="p-1.5 rounded-lg text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[#091029] border border-blue-400/15">
                <div className="text-[11px] text-slate-400">Eligible Game Pot</div>
                <div className="text-base font-bold text-white mt-0.5">{fmtINR(selectedTx.total_pot)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#091029] border border-blue-400/15">
                <div className="text-[11px] text-slate-400">Rate Captured</div>
                <div className="text-base font-bold text-blue-300 mt-0.5">{selectedTx.commission_rate}%</div>
              </div>
              <div className="p-3 rounded-xl bg-[#091029] border border-emerald-500/25">
                <div className="text-[11px] text-slate-400">Total Commission</div>
                <div className="text-base font-bold text-emerald-400 mt-0.5">{fmtINR(selectedTx.total_commission)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#091029] border border-blue-400/15">
                <div className="text-[11px] text-slate-400">Winner Net Payout</div>
                <div className="text-base font-bold text-white mt-0.5">{fmtINR(selectedTx.net_payout)}</div>
                <div className="text-[10px] text-slate-400">Gross: {fmtINR(selectedTx.gross_payout)}</div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-300 mb-2">
                Admin-Wise Proportionate Commission Distribution
              </h4>
              <div className="overflow-x-auto rounded-xl border border-blue-400/15">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-400 bg-[#091029] border-b border-blue-400/15">
                      <th className="p-2.5">Admin / Agent</th>
                      <th className="p-2.5 text-right">Players&apos; Contribution</th>
                      <th className="p-2.5 text-right">Pot Share %</th>
                      <th className="p-2.5 text-right">Commission Credited</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {selectedTx.admin_distributions.map((d) => (
                      <tr key={d.adminId}>
                        <td className="p-2.5 font-semibold text-white">
                          {d.adminName} <span className="text-slate-400 font-normal">({d.adminCode})</span>
                        </td>
                        <td className="p-2.5 text-right tabular-nums text-slate-200">{fmtINR(d.contribution)}</td>
                        <td className="p-2.5 text-right tabular-nums text-blue-300">{d.sharePct}%</td>
                        <td className="p-2.5 text-right tabular-nums font-bold text-emerald-400">{fmtINR(d.commissionAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-300 mb-2">
                Participating Players &amp; Eligible Contributions
              </h4>
              <div className="overflow-x-auto rounded-xl border border-blue-400/15">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-400 bg-[#091029] border-b border-blue-400/15">
                      <th className="p-2.5">Player</th>
                      <th className="p-2.5">Owning Admin / Agent</th>
                      <th className="p-2.5 text-right">Eligible Contribution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-400/10">
                    {selectedTx.participants.map((p, idx) => (
                      <tr key={`${p.playerId}-${idx}`}>
                        <td className="p-2.5 font-medium text-white">
                          {p.playerName} <span className="text-slate-400">({p.playerCode})</span>
                        </td>
                        <td className="p-2.5 text-slate-300">
                          {p.adminName} ({p.adminCode})
                        </td>
                        <td className="p-2.5 text-right tabular-nums text-white">{fmtINR(p.contribution)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Commission Payout Modal (Part 9) */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm grid place-items-center p-4" onClick={() => setPayTarget(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[#0d1533] border border-blue-400/20 p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-white">Pay Commission — {payTarget.acc.name}</h3>
            <p className="text-xs text-slate-400">
              Account: {payTarget.acc.code} • Pending Payable: <strong className="text-amber-300">{fmtINR(payTarget.payable)}</strong>
            </p>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Payout Amount (₹)</label>
              <input
                type="number"
                min={1}
                max={payTarget.payable}
                value={payAmt}
                onChange={(e) => setPayAmt(e.target.value.replace(/[^\d]/g, ""))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Payment Note</label>
              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={creditWallet}
                onChange={(e) => setCreditWallet(e.target.checked)}
                className="rounded border-slate-500"
              />
              Also credit this amount directly to {payTarget.acc.name}&apos;s wallet
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPayTarget(null)} className="px-4 py-2 rounded-xl text-xs font-medium bg-white/5 text-slate-300">
                Cancel
              </button>
              <button
                disabled={saving || !Number(payAmt) || Number(payAmt) > payTarget.payable}
                onClick={submitPayout}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
              >
                {saving ? "Processing…" : "Confirm Payout"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSaveOpen}
        title="Save Commission & Private Table Settings?"
        message="Updated rates and Private Table fees will be logged in history and applied to all new games and private tables. Historical transactions remain untouched."
        confirmLabel="Save Settings"
        busy={saving}
        onConfirm={saveSettings}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Percent, Coins, CheckCircle2, Save, RefreshCw, DollarSign, Search } from "lucide-react";
import { type Account, downline, transferCoins, ROLE_LABEL } from "../lib/hierarchy";
import { apiFetch, errText, supabase } from "../lib/supabase";
import type { AdminCtx, CommissionSettingsConfig } from "./adminTypes";
import { fmtDateTime, fmtINR } from "./adminTypes";
import { ConfirmDialog, CsvButton, exportRowsToCsv, PageHeader, SectionCard, StatCard, StatusBadge } from "./AdminUi";

const GAME_LABELS: Record<string, string> = {
  cricket: "Cricket Exchange",
  "teen-patti": "Teen Patti",
  rummy: "Rummy (13 & 21 Card)",
  poker: "Poker",
  ludo: "Ludo",
  aviator: "Aviator",
  roulette: "Roulette",
  blackjack: "Blackjack",
  "andar-bahar": "Andar Bahar",
  matka: "Matka",
  jili: "JILI Slots",
  "nine-wickets": "9Wickets Sports",
};

export function CommissionView({
  me,
  accounts,
  reload,
  mode,
}: AdminCtx & { mode: "statement" | "settings" }) {
  const [cfg, setCfg] = useState<CommissionSettingsConfig | null>(null);
  const [gameRates, setGameRates] = useState<Record<string, number>>({});
  const [accountRates, setAccountRates] = useState<Record<string, number>>({});
  const [turnoverByUser, setTurnoverByUser] = useState<Map<string, number>>(new Map());
  const [tableFeesTotal, setTableFeesTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Payout modal state
  const [payTarget, setPayTarget] = useState<{ acc: Account; payable: number } | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payNote, setPayNote] = useState("");
  const [transferToWallet, setTransferToWallet] = useState(true);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const staffList = useMemo(() => {
    const visible = me.role === "superadmin" ? accounts : [me, ...downline(accounts, me.id)];
    return visible.filter((a) => a.role === "admin" || a.role === "agent");
  }, [accounts, me]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const sb = supabase();
      const [settingsRes, betsRes, feesRes] = await Promise.all([
        apiFetch("/api/admin-settings").then((r) => r.json()),
        sb.from("ledger").select("user_id,amount").eq("kind", "bet").order("created_at", { ascending: false }).limit(2000),
        sb.from("table_fees").select("fee").limit(1000),
      ]);

      if (settingsRes?.commission) {
        setCfg(settingsRes.commission);
        setGameRates(settingsRes.commission.gameRates || {});
        setAccountRates(settingsRes.commission.accountRates || {});
      }

      const map = new Map<string, number>();
      if (betsRes.data) {
        for (const r of betsRes.data as { user_id: string; amount: number }[]) {
          map.set(r.user_id, (map.get(r.user_id) || 0) + Math.abs(Number(r.amount || 0)));
        }
      }
      setTurnoverByUser(map);

      if (feesRes.data) {
        setTableFeesTotal((feesRes.data as { fee: number }[]).reduce((s, r) => s + Number(r.fee || 0), 0));
      }
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const staffRows = useMemo(() => {
    const avgGameRate =
      Object.values(gameRates).length > 0
        ? Object.values(gameRates).reduce((a, b) => a + b, 0) / Object.values(gameRates).length
        : 2.5;
    const payouts = cfg?.payouts || [];

    return staffList
      .map((acc) => {
        const dlPlayers = downline(accounts, acc.id).filter((d) => d.role === "player");
        const turnover = dlPlayers.reduce((s, p) => s + (turnoverByUser.get(p.id) || 0), 0);
        const rate = accountRates[acc.id] ?? Number(avgGameRate.toFixed(2));
        const earned = Math.round((turnover * rate) / 100);
        const paid = payouts.filter((p) => p.accountId === acc.id).reduce((s, p) => s + Number(p.amount || 0), 0);
        const payable = Math.max(0, earned - paid);
        return { acc, playerCount: dlPlayers.length, turnover, rate, earned, paid, payable };
      })
      .filter((r) => {
        const needle = q.trim().toLowerCase();
        if (!needle) return true;
        return r.acc.name.toLowerCase().includes(needle) || r.acc.code.toLowerCase().includes(needle);
      });
  }, [staffList, accounts, turnoverByUser, accountRates, gameRates, cfg?.payouts, q]);

  const totals = useMemo(() => {
    return staffRows.reduce(
      (t, r) => ({
        turnover: t.turnover + r.turnover,
        earned: t.earned + r.earned,
        paid: t.paid + r.paid,
        payable: t.payable + r.payable,
      }),
      { turnover: 0, earned: 0, paid: 0, payable: 0 }
    );
  }, [staffRows]);

  const saveRates = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "commission_rates", gameRates, accountRates }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save commission settings");
      setCfg(json.commission);
      setFeedback({ ok: true, text: "Commission rates saved and recorded in Admin Activity Logs." });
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
      if (transferToWallet) {
        await transferCoins(payTarget.acc.id, amt, payNote.trim() || "Commission payout");
        await reload();
      }
      const res = await apiFetch("/api/admin-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "commission_payout",
          accountId: payTarget.acc.id,
          accountName: payTarget.acc.name,
          accountCode: payTarget.acc.code,
          role: payTarget.acc.role,
          amount: amt,
          note: payNote.trim() || (transferToWallet ? "Paid to wallet" : "Settled offline"),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to record payout");
      setCfg(json.commission);
      setFeedback({
        ok: true,
        text: `Recorded commission payout of ${fmtINR(amt)} for ${payTarget.acc.name} (${payTarget.acc.code})${transferToWallet ? " and credited to their wallet" : ""}.`,
      });
      setPayTarget(null);
      setPayAmt("");
      setPayNote("");
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === "statement" ? "Commission Statement & Payouts" : "Commission Settings"}
        subtitle={
          mode === "statement"
            ? "Track game-wise commissions, individual admin/agent earnings, payable balances, and payout history."
            : "Configure game-wise commission percentages and custom rates for individual Admins and Agents."
        }
        right={
          <>
            <CsvButton
              disabled={staffRows.length === 0}
              onClick={() =>
                exportRowsToCsv(
                  "commission_statement",
                  staffRows.map((r) => ({
                    Name: r.acc.name,
                    Code: r.acc.code,
                    Role: ROLE_LABEL[r.acc.role],
                    "Downline Players": r.playerCount,
                    "Downline Turnover": r.turnover,
                    "Rate (%)": r.rate,
                    "Commission Earned": r.earned,
                    "Already Paid": r.paid,
                    "Payable Balance": r.payable,
                  }))
                )
              }
            />
            <button
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </>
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Private Table Fees" value={fmtINR(tableFeesTotal)} hint="Actual commission collected on private tables" icon={<Coins size={20} />} tone="green" />
        <StatCard label="Staff Commission Earned" value={fmtINR(totals.earned)} hint="Calculated on downline player turnover" icon={<Percent size={20} />} tone="blue" />
        <StatCard label="Total Paid Out" value={fmtINR(totals.paid)} hint="Settled commission payouts recorded" icon={<CheckCircle2 size={20} />} tone="slate" />
        <StatCard label="Payable Balance" value={fmtINR(totals.payable)} hint="Remaining commission owed to staff" icon={<DollarSign size={20} />} tone={totals.payable > 0 ? "amber" : "green"} />
      </div>

      {mode === "settings" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SectionCard
            title="Game-Wise Commission Rates (%)"
            subtitle="Set default commission percentage per game category"
            right={
              me.role === "superadmin" && (
                <button
                  onClick={() => setConfirmSaveOpen(true)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition"
                >
                  <Save size={14} /> Save Rates
                </button>
              )
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries(GAME_LABELS).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#091029] border border-blue-400/15">
                  <span className="text-sm font-medium text-slate-200">{label}</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
                      disabled={me.role !== "superadmin"}
                      value={gameRates[key] ?? 2}
                      onChange={(e) => setGameRates((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                      className="w-20 px-2.5 py-1.5 rounded-lg bg-[#060b1d] border border-blue-400/25 text-right text-sm font-semibold text-white outline-none focus:border-blue-400"
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Individual Admin / Agent Rates (%)"
            subtitle="Override the default rate for specific Admins or Agents"
            right={
              me.role === "superadmin" && (
                <button
                  onClick={() => setConfirmSaveOpen(true)}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition"
                >
                  <Save size={14} /> Save Overrides
                </button>
              )
            }
          >
            <div className="space-y-2.5">
              {staffList.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#091029] border border-blue-400/15">
                  <div>
                    <div className="text-sm font-semibold text-white">{a.name} ({a.code})</div>
                    <div className="text-xs text-slate-400">{ROLE_LABEL[a.role]}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
                      disabled={me.role !== "superadmin"}
                      placeholder="Default"
                      value={accountRates[a.id] ?? ""}
                      onChange={(e) => {
                        const v = e.target.value;
                        setAccountRates((prev) => {
                          const next = { ...prev };
                          if (v === "") delete next[a.id];
                          else next[a.id] = Number(v);
                          return next;
                        });
                      }}
                      className="w-24 px-2.5 py-1.5 rounded-lg bg-[#060b1d] border border-blue-400/25 text-right text-sm font-semibold text-white outline-none focus:border-blue-400"
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </div>
                </div>
              ))}
              {staffList.length === 0 && <p className="text-sm text-slate-400 py-6 text-center">No Admin or Agent accounts found.</p>}
            </div>
          </SectionCard>
        </div>
      ) : (
        <>
          <SectionCard
            title="Admin & Agent Commission Breakdown"
            subtitle="Shows each staff member's downline turnover, commission rate, earned amount, and payable balance."
          >
            <div className="relative mb-4 max-w-sm">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Admin or Agent…"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                    <th className="py-3 pr-3">Admin / Agent</th>
                    <th className="py-3 px-3">Role</th>
                    <th className="py-3 px-3 text-right">Players</th>
                    <th className="py-3 px-3 text-right">Downline Turnover</th>
                    <th className="py-3 px-3 text-right">Rate</th>
                    <th className="py-3 px-3 text-right">Earned</th>
                    <th className="py-3 px-3 text-right">Paid</th>
                    <th className="py-3 px-3 text-right">Payable</th>
                    {me.role === "superadmin" && <th className="py-3 pl-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-400/10">
                  {staffRows.map((r) => (
                    <tr key={r.acc.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-white">{r.acc.name}</div>
                        <div className="text-xs text-slate-400">{r.acc.code}</div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge tone={r.acc.role === "admin" ? "blue" : "gray"}>{ROLE_LABEL[r.acc.role]}</StatusBadge>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-200">{r.playerCount}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-200">{fmtINR(r.turnover)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-blue-300 font-semibold">{r.rate}%</td>
                      <td className="py-3 px-3 text-right tabular-nums text-emerald-400 font-semibold">{fmtINR(r.earned)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-300">{fmtINR(r.paid)}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold text-amber-300">{fmtINR(r.payable)}</td>
                      {me.role === "superadmin" && (
                        <td className="py-3 pl-3 text-right">
                          <button
                            onClick={() => {
                              setPayTarget({ acc: r.acc, payable: r.payable });
                              setPayAmt(String(r.payable > 0 ? r.payable : ""));
                              setPayNote("Commission settlement");
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/30"
                          >
                            Pay
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {!loading && staffRows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        No Admin or Agent commission records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title="Commission Payment Records" subtitle="History of all commission settlements paid to Admins and Agents">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                    <th className="py-3 pr-3">Ref ID</th>
                    <th className="py-3 px-3">Recipient</th>
                    <th className="py-3 px-3 text-right">Amount Paid</th>
                    <th className="py-3 px-3">Note</th>
                    <th className="py-3 px-3">Paid By</th>
                    <th className="py-3 pl-3 text-right">Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-400/10">
                  {(cfg?.payouts || []).map((p) => (
                    <tr key={p.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 pr-3 font-mono text-xs text-slate-400">{p.id}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-white">{p.accountName}</div>
                        <div className="text-xs text-slate-400">{p.accountCode} • {p.role}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-emerald-400 tabular-nums">{fmtINR(p.amount)}</td>
                      <td className="py-3 px-3 text-xs text-slate-300">{p.note}</td>
                      <td className="py-3 px-3 text-xs text-slate-300">{p.paidBy}</td>
                      <td className="py-3 pl-3 text-right text-xs text-slate-400 whitespace-nowrap">{fmtDateTime(p.paidAt)}</td>
                    </tr>
                  ))}
                  {(cfg?.payouts || []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No commission payouts recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}

      {/* Commission Payout Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm grid place-items-center p-4" onClick={() => setPayTarget(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[#0d1533] border border-blue-400/20 p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-white">Pay Commission — {payTarget.acc.name}</h3>
            <p className="text-xs text-slate-400">
              Account: {payTarget.acc.code} • Suggested payable: <strong className="text-amber-300">{fmtINR(payTarget.payable)}</strong>
            </p>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Payout Amount (₹)</label>
              <input
                type="number"
                min={1}
                value={payAmt}
                onChange={(e) => setPayAmt(e.target.value.replace(/[^\d]/g, ""))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Note</label>
              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
              />
            </div>
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={transferToWallet}
                onChange={(e) => setTransferToWallet(e.target.checked)}
                className="rounded border-slate-500"
              />
              Also credit this amount directly to {payTarget.acc.name}&apos;s wallet (recommended for full ledger reconciliation)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPayTarget(null)} className="px-4 py-2 rounded-xl text-xs font-medium bg-white/5 text-slate-300">
                Cancel
              </button>
              <button
                disabled={saving || !Number(payAmt)}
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
        title="Save Commission Settings?"
        message="This will update the game-wise and individual Admin/Agent commission rates and record the change in Admin Activity Logs."
        confirmLabel="Save Settings"
        busy={saving}
        onConfirm={saveRates}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, PlusCircle, MinusCircle, RefreshCw, ArrowUpDown, ChevronLeft, ChevronRight, ShieldAlert } from "lucide-react";
import { type Account, downline, transferCoins, ROLE_LABEL } from "../lib/hierarchy";
import { errText, supabase } from "../lib/supabase";
import type { AdminCtx } from "./adminTypes";
import { fmtDateTime, fmtINR } from "./adminTypes";
import { ConfirmDialog, CsvButton, exportRowsToCsv, PageHeader, SectionCard, StatCard, StatusBadge } from "./AdminUi";

interface LedgerRow {
  id: number;
  user_id: string;
  amount: number;
  balance_after: number;
  kind: string;
  note: string | null;
  created_at: string;
}

const KIND_META: Record<string, { label: string; tone: "green" | "red" | "amber" | "blue" | "gray"; explain: string }> = {
  mint: { label: "Minted", tone: "green", explain: "New coins created by Super Admin" },
  burn: { label: "Deducted", tone: "red", explain: "Coins removed by Super Admin" },
  transfer_in: { label: "Deposit / In", tone: "green", explain: "Coins credited to wallet" },
  transfer_out: { label: "Withdraw / Out", tone: "red", explain: "Coins debited from wallet" },
  bet: { label: "Bet Placed", tone: "amber", explain: "Stake deducted for game play" },
  win: { label: "Game Payout", tone: "green", explain: "Winnings credited to player" },
  refund: { label: "Refund", tone: "blue", explain: "Bet stake returned to player" },
};

export function WalletTransactionsView({ accounts, onOpenDetails }: AdminCtx) {
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase()
      .from("ledger")
      .select("id,user_id,amount,balance_after,kind,note,created_at")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (data) setRows(data as LedgerRow[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (kind !== "all" && r.kind !== kind) return false;
      if (!needle) return true;
      const acc = accMap.get(r.user_id);
      return (
        (acc?.name || "").toLowerCase().includes(needle) ||
        (acc?.code || "").toLowerCase().includes(needle) ||
        (r.note || "").toLowerCase().includes(needle) ||
        String(r.id).includes(needle)
      );
    });
  }, [rows, kind, q, accMap]);

  const summary = useMemo(() => {
    let credits = 0;
    let debits = 0;
    for (const r of filtered) {
      if (r.amount >= 0) credits += r.amount;
      else debits += Math.abs(r.amount);
    }
    return { credits, debits, net: credits - debits };
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Wallet Transactions"
        subtitle="Complete record of every deposit, withdrawal, bet, payout, and manual adjustment."
        right={
          <>
            <CsvButton
              disabled={filtered.length === 0}
              onClick={() =>
                exportRowsToCsv(
                  "wallet_transactions",
                  filtered.map((r) => {
                    const a = accMap.get(r.user_id);
                    return {
                      ID: r.id,
                      Account: a?.name || r.user_id,
                      Code: a?.code || "",
                      Type: KIND_META[r.kind]?.label || r.kind,
                      Amount: r.amount,
                      "Balance After": r.balance_after,
                      Note: r.note || "",
                      Date: fmtDateTime(r.created_at),
                    };
                  })
                )
              }
            />
            <button
              onClick={load}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total Credits (Filtered)" value={fmtINR(summary.credits)} hint="Money added or won in filtered rows" tone="green" />
        <StatCard label="Total Debits (Filtered)" value={fmtINR(summary.debits)} hint="Money withdrawn or bet in filtered rows" tone="red" />
        <StatCard label="Matching Entries" value={filtered.length.toLocaleString("en-IN")} hint={`Page ${page} of ${totalPages}`} tone="blue" />
      </div>

      <SectionCard>
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search by player/agent name, ID code, or note…"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white placeholder:text-slate-400 outline-none focus:border-blue-400"
            />
          </div>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
            className="px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
          >
            <option value="all">All Transaction Types</option>
            <option value="transfer_in">Deposits / Credits</option>
            <option value="transfer_out">Withdrawals / Debits</option>
            <option value="mint">Minted Coins</option>
            <option value="burn">Deducted Coins</option>
            <option value="bet">Game Bets</option>
            <option value="win">Game Payouts</option>
            <option value="refund">Refunds</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                <th className="py-3 pr-3">TXN #</th>
                <th className="py-3 px-3">Account</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-3 text-right">Balance After</th>
                <th className="py-3 px-3">Explanation / Note</th>
                <th className="py-3 pl-3 text-right">Date &amp; Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-400/10">
              {paged.map((r) => {
                const acc = accMap.get(r.user_id);
                const meta = KIND_META[r.kind] || { label: r.kind, tone: "gray" as const, explain: "" };
                const pos = r.amount >= 0;
                return (
                  <tr key={r.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 pr-3 font-mono text-xs text-slate-400">#{r.id}</td>
                    <td className="py-3 px-3">
                      {acc ? (
                        <button onClick={() => onOpenDetails(acc)} className="text-left hover:underline">
                          <div className="font-medium text-white">{acc.name}</div>
                          <div className="text-xs text-slate-400">{acc.code} • {ROLE_LABEL[acc.role]}</div>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">{r.user_id.slice(0, 8)}</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    </td>
                    <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${pos ? "text-emerald-400" : "text-rose-400"}`}>
                      {pos ? "+" : "-"}{fmtINR(Math.abs(r.amount))}
                    </td>
                    <td className="py-3 px-3 text-right text-slate-200 tabular-nums whitespace-nowrap">
                      {fmtINR(r.balance_after)}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-300 max-w-xs truncate" title={r.note || meta.explain}>
                      {r.note || meta.explain}
                    </td>
                    <td className="py-3 pl-3 text-right text-xs text-slate-400 whitespace-nowrap">
                      {fmtDateTime(r.created_at)}
                    </td>
                  </tr>
                );
              })}
              {!loading && paged.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    No matching transactions found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-4 mt-4 border-t border-blue-400/10 text-xs text-slate-300">
            <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of {filtered.length}</span>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <span className="font-semibold">Page {page} / {totalPages}</span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 inline-flex items-center gap-1"
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export function BalanceAdjustmentsView({ me, accounts, reload, permissions }: AdminCtx) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [dir, setDir] = useState<"give" | "take">("give");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const targets = useMemo(() => {
    const list = me.role === "superadmin" ? accounts.filter((a) => a.id !== me.id) : downline(accounts, me.id);
    const needle = search.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (a) =>
        a.name.toLowerCase().includes(needle) ||
        a.code.toLowerCase().includes(needle) ||
        (a.username || "").toLowerCase().includes(needle) ||
        (a.phone || "").includes(needle)
    );
  }, [accounts, me, search]);

  const target: Account | undefined = useMemo(() => targets.find((a) => a.id === selectedId) || accounts.find((a) => a.id === selectedId), [targets, accounts, selectedId]);
  const amtNum = Math.round(Number(amount) || 0);

  if (!permissions.canAdjustBalance) {
    return (
      <div className="space-y-6">
        <PageHeader title="Balance Adjustments" subtitle="Manual wallet credit & debit tool" />
        <SectionCard>
          <div className="flex items-center gap-3 text-amber-300 text-sm">
            <ShieldAlert size={20} />
            <span>Your role does not have permission to adjust balances. Contact Super Admin in Settings → Permissions.</span>
          </div>
        </SectionCard>
      </div>
    );
  }

  const executeAdjustment = async () => {
    if (!target || amtNum <= 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      await transferCoins(target.id, dir === "give" ? amtNum : -amtNum, note.trim() || (dir === "give" ? "Admin deposit adjustment" : "Admin withdrawal adjustment"));
      await reload();
      setFeedback({
        ok: true,
        text: `${dir === "give" ? "Credited" : "Deducted"} ${fmtINR(amtNum)} ${dir === "give" ? "to" : "from"} ${target.name} (${target.code}). Ledger & audit log updated.`,
      });
      setAmount("");
      setNote("");
    } catch (e) {
      setFeedback({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Balance Adjustments"
        subtitle="Safely credit or deduct wallet coins with automatic ledger reconciliation and audit logging."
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
        <SectionCard title="1. Select Account" subtitle="Choose a player, agent, or admin from your network">
          <div className="relative mb-3">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code (e.g. GH...), phone…"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white placeholder:text-slate-400 outline-none focus:border-blue-400"
            />
          </div>
          <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
            {targets.slice(0, 60).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setSelectedId(a.id)}
                className={`w-full text-left flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition ${
                  selectedId === a.id
                    ? "bg-blue-600/20 border-blue-400/50 text-white"
                    : "bg-[#091029] border-blue-400/10 hover:border-blue-400/30 text-slate-200"
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{a.name}</div>
                  <div className="text-xs text-slate-400">{a.code} • {ROLE_LABEL[a.role]}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-emerald-400 tabular-nums">{fmtINR(a.coins)}</div>
                  <StatusBadge tone={a.status === "Active" ? "green" : "red"}>{a.status}</StatusBadge>
                </div>
              </button>
            ))}
            {targets.length === 0 && <div className="py-8 text-center text-sm text-slate-400">No matching accounts found.</div>}
          </div>
        </SectionCard>

        <SectionCard title="2. Adjustment Details" subtitle="Review the before & after balance before confirming">
          {!target ? (
            <div className="py-12 text-center text-sm text-slate-400">Select an account on the left to adjust its balance.</div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#091029] border border-blue-400/15 p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400">Selected Account</div>
                  <div className="text-base font-bold text-white mt-0.5">{target.name} ({target.code})</div>
                  <div className="text-xs text-slate-400">{ROLE_LABEL[target.role]}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Current Balance</div>
                  <div className="text-lg font-bold text-emerald-400 tabular-nums">{fmtINR(target.coins)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDir("give")}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border transition ${
                    dir === "give"
                      ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <PlusCircle size={16} /> Credit (Add)
                </button>
                <button
                  type="button"
                  onClick={() => setDir("take")}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border transition ${
                    dir === "take"
                      ? "bg-rose-500/20 border-rose-400/50 text-rose-300"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <MinusCircle size={16} /> Debit (Deduct)
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Amount (₹)</label>
                <input
                  type="number"
                  min={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
                  placeholder="Enter whole coin amount"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Reason / Audit Note</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Manual bank deposit verified / Settlement"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080e24] border border-blue-400/20 text-sm text-white outline-none focus:border-blue-400"
                />
              </div>

              {amtNum > 0 && (
                <div className="rounded-xl bg-blue-500/10 border border-blue-400/25 p-3.5 flex items-center justify-between text-xs">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <ArrowUpDown size={14} className="text-blue-400" /> Projected New Balance:
                  </span>
                  <span className="font-bold text-white text-sm tabular-nums">
                    {fmtINR(dir === "give" ? target.coins + amtNum : Math.max(0, target.coins - amtNum))}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={amtNum <= 0 || (dir === "take" && amtNum > target.coins) || (dir === "give" && me.role !== "superadmin" && amtNum > me.coins)}
                onClick={() => setConfirmOpen(true)}
                className={`w-full py-3 rounded-xl text-sm font-semibold text-white transition disabled:opacity-40 ${
                  dir === "give" ? "bg-emerald-600 hover:bg-emerald-500" : "bg-rose-600 hover:bg-rose-500"
                }`}
              >
                {dir === "give" ? `Credit ${amtNum > 0 ? fmtINR(amtNum) : "Coins"}` : `Deduct ${amtNum > 0 ? fmtINR(amtNum) : "Coins"}`}
              </button>
              {dir === "take" && amtNum > target.coins && (
                <p className="text-xs text-rose-400">Cannot deduct more than the account&apos;s current balance ({fmtINR(target.coins)}).</p>
              )}
              {dir === "give" && me.role !== "superadmin" && amtNum > me.coins && (
                <p className="text-xs text-rose-400">Insufficient balance in your wallet ({fmtINR(me.coins)}).</p>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={dir === "give" ? "Confirm Balance Credit" : "Confirm Balance Deduction"}
        message={`Are you sure you want to ${dir === "give" ? "credit" : "deduct"} ${fmtINR(amtNum)} ${dir === "give" ? "to" : "from"} ${target?.name} (${target?.code})? This will immediately update their wallet and create a permanent ledger & audit log entry.`}
        confirmLabel={dir === "give" ? "Yes, Credit Balance" : "Yes, Deduct Balance"}
        danger={dir === "take"}
        busy={busy}
        onConfirm={executeAdjustment}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

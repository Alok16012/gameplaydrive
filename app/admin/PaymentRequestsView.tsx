"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, supabase } from "../lib/supabase";
import { Check, X, ArrowDownLeft, Plus } from "lucide-react";

const PR_CHANGED_EVENT = "khelobaazi:payment-requests-changed";

// supabase().channel(name) hands back the SAME channel when the name is already open, and adding a listener to a
// channel that is already subscribed throws — which took the whole admin page down (the badge is mounted twice:
// sidebar + mobile tab bar). Every subscription gets its own name.
let channelSeq = 0;
const uniqueChannel = (base: string) => `${base}-${++channelSeq}-${Math.random().toString(36).slice(2, 8)}`;

/** Live red badge on the Payment Requests tab showing pending Deposit & Withdrawal counts. */
export function PaymentRequestsBadge({ type }: { type?: "deposit" | "withdraw" }) {
  const [counts, setCounts] = useState<{ deposit: number; withdraw: number }>({ deposit: 0, withdraw: 0 });

  const loadCounts = useCallback(async () => {
    const { data, error } = await supabase()
      .from("payment_requests")
      .select("type")
      .eq("status", "pending");
    if (error || !data) return;
    let deposit = 0;
    let withdraw = 0;
    for (const row of data as { type: string }[]) {
      if (row.type === "deposit") deposit++;
      else if (row.type === "withdraw") withdraw++;
    }
    setCounts({ deposit, withdraw });
  }, []);

  useEffect(() => {
    loadCounts();
    const sb = supabase();
    const ch = sb
      .channel(uniqueChannel("admin-payment-requests-badge"))
      .on("postgres_changes", { event: "*", schema: "public", table: "payment_requests" }, () => {
        loadCounts();
      })
      .subscribe();
    const onChanged = () => loadCounts();
    const onFocus = () => { if (!document.hidden) loadCounts(); };
    window.addEventListener(PR_CHANGED_EVENT, onChanged);
    window.addEventListener("focus", onFocus);
    const t = setInterval(loadCounts, 15000);
    return () => {
      sb.removeChannel(ch);
      window.removeEventListener(PR_CHANGED_EVENT, onChanged);
      window.removeEventListener("focus", onFocus);
      clearInterval(t);
    };
  }, [loadCounts]);

  const total = type === "deposit" ? counts.deposit : type === "withdraw" ? counts.withdraw : counts.deposit + counts.withdraw;
  if (total <= 0) return null;

  return (
    <span
      title={`${counts.deposit} pending deposit(s), ${counts.withdraw} pending withdrawal(s)`}
      className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none shadow-[0_0_8px_rgba(244,63,94,0.6)]"
    >
      {total > 99 ? "99+" : total}
    </span>
  );
}

export function PaymentRequestsView({ me, onReload, initialFilter = "all" }: { me: any; onReload?: () => void; initialFilter?: "all" | "deposit" | "withdraw" }) {
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "deposit" | "withdraw">(initialFilter);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const loadRequests = useCallback(async () => {
    const { data, error } = await supabase()
      .from("payment_requests")
      .select(`
        *,
        profiles (
          code,
          name,
          username
        )
      `)
      .order("created_at", { ascending: false });

    if (data && !error) {
      setRequests(data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadRequests();
    const sb = supabase();
    const ch = sb
      .channel(uniqueChannel("admin-payment-requests-list"))
      .on("postgres_changes", { event: "*", schema: "public", table: "payment_requests" }, () => {
        loadRequests();
      })
      .subscribe();
    return () => {
      sb.removeChannel(ch);
    };
  }, [me, loadRequests]);

  const pendingDeposit = requests.filter((r) => r.status === "pending" && r.type === "deposit").length;
  const pendingWithdraw = requests.filter((r) => r.status === "pending" && r.type === "withdraw").length;
  const shown = filter === "all" ? requests : requests.filter((r) => r.type === filter);

  const updateStatus = async (id: string, status: "approved" | "rejected") => {
    if (busyId) return;
    setBusyId(id);
    setNotice(null);
    try {
      const r = await apiFetch("/api/payment-requests/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setNotice({ ok: false, text: j.error ?? "Failed to update request" });
      } else {
        setNotice({
          ok: true,
          text:
            status === "approved"
              ? `Approved #${id.slice(0, 8).toUpperCase()}${typeof j.balance === "number" ? ` • New balance: ₹ ${j.balance.toLocaleString("en-IN")}` : ""}`
              : `Rejected #${id.slice(0, 8).toUpperCase()}`,
        });
        await loadRequests();
        window.dispatchEvent(new Event(PR_CHANGED_EVENT));
        onReload?.();
      }
    } catch {
      setNotice({ ok: false, text: "Network error — please try again" });
    }
    setBusyId(null);
  };

  return (
    <div className="fadein space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Payment Requests</h1>
        <p className="text-white/50 text-sm mt-1">Manage player deposit and withdrawal requests</p>
      </div>

      {/* Filter tabs with live red pending badges for Deposit & Withdrawal */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilter("all")}
          className={`pill px-3.5 py-1.5 text-xs font-semibold flex items-center gap-2 transition ${filter === "all" ? "btn-green" : "bg-white/5 text-white/75 hover:bg-white/10"}`}
        >
          <span>All</span>
          {pendingDeposit + pendingWithdraw > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none">
              {pendingDeposit + pendingWithdraw}
            </span>
          )}
        </button>
        <button
          onClick={() => setFilter("deposit")}
          className={`pill px-3.5 py-1.5 text-xs font-semibold flex items-center gap-2 transition ${filter === "deposit" ? "btn-green" : "bg-white/5 text-white/75 hover:bg-white/10"}`}
        >
          <span>Deposits</span>
          {pendingDeposit > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none">
              {pendingDeposit}
            </span>
          )}
        </button>
        <button
          onClick={() => setFilter("withdraw")}
          className={`pill px-3.5 py-1.5 text-xs font-semibold flex items-center gap-2 transition ${filter === "withdraw" ? "btn-green" : "bg-white/5 text-white/75 hover:bg-white/10"}`}
        >
          <span>Withdrawals</span>
          {pendingWithdraw > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none">
              {pendingWithdraw}
            </span>
          )}
        </button>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-medium border ${
            notice.ok
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/15 border-rose-500/30 text-rose-300"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Mobile card list (fits cleanly within mobile screen width) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="card p-6 text-center text-white/50 text-sm animate-pulse">Loading...</div>
        ) : shown.length === 0 ? (
          <div className="card p-6 text-center text-white/50 text-sm">No requests found.</div>
        ) : (
          shown.map((r) => (
            <div key={r.id} className="card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs text-white/60">#{String(r.id).slice(0, 8).toUpperCase()}</span>
                  <span className="font-mono text-xs font-semibold text-gold-300 truncate">{r.profiles?.code || "Unknown"}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                    r.status === "pending"
                      ? "bg-amber-500/10 text-amber-400"
                      : r.status === "approved"
                      ? "bg-emerald-500/10 text-emerald-400"
                      : "bg-rose-500/10 text-rose-400"
                  }`}
                >
                  {r.status.toUpperCase()}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                {r.type === "withdraw" ? (
                  <span className="inline-flex items-center gap-1 text-rose-400 text-xs font-semibold bg-rose-500/10 px-2 py-0.5 rounded">
                    <ArrowDownLeft size={13} /> Withdraw
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-neon-400 text-xs font-semibold bg-neon-500/10 px-2 py-0.5 rounded">
                    <Plus size={13} /> Deposit
                  </span>
                )}
                <div className="text-sm font-bold text-white">
                  {r.type === "withdraw" ? (
                    `₹ ${Number(r.amount ?? 0).toLocaleString("en-IN")}`
                  ) : (
                    <span>{r.amount ? `₹ ${Number(r.amount).toLocaleString("en-IN")} • ` : ""}UTR: {r.utr}</span>
                  )}
                </div>
              </div>

              {r.bank_details && (
                <div className="text-xs text-white/75 bg-white/[0.03] border border-white/5 rounded-lg px-2.5 py-2 whitespace-pre-line break-words">
                  {r.bank_details}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                <span className="text-[11px] text-white/45">{new Date(r.created_at).toLocaleString()}</span>
                {r.status === "pending" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => updateStatus(r.id, "approved")}
                      disabled={busyId === r.id}
                      className="px-2.5 py-1.5 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/35 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition disabled:opacity-40"
                    >
                      <Check size={14} /> Approve
                    </button>
                    <button
                      onClick={() => updateStatus(r.id, "rejected")}
                      disabled={busyId === r.id}
                      className="px-2.5 py-1.5 bg-rose-500/20 text-rose-300 hover:bg-rose-500/35 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition disabled:opacity-40"
                    >
                      <X size={14} /> Reject
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop table with isolated horizontal scroll */}
      <div className="hidden md:block card overflow-x-auto">
        <table className="w-full text-left text-sm whitespace-nowrap">
          <thead>
            <tr className="border-b border-white/10 text-white/50 text-xs uppercase">
              <th className="px-4 py-3 font-semibold">Txn ID</th>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Player</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">Amount / UTR</th>
              <th className="px-4 py-3 font-semibold">Bank / UPI Details</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-white/50 animate-pulse">Loading...</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-white/50">No requests found.</td></tr>
            ) : (
              shown.map((r) => (
                <tr key={r.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
                  <td className="px-4 py-3 font-mono text-xs text-white/60">#{String(r.id).slice(0, 8).toUpperCase()}</td>
                  <td className="px-4 py-3 text-white/70">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3 font-mono text-gold-300">{r.profiles?.code || "Unknown"}</td>
                  <td className="px-4 py-3">
                    {r.type === "withdraw" ? (
                      <span className="inline-flex items-center gap-1 text-rose-400 text-xs font-semibold bg-rose-500/10 px-2 py-1 rounded"><ArrowDownLeft size={14} /> Withdraw</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-neon-400 text-xs font-semibold bg-neon-500/10 px-2 py-1 rounded"><Plus size={14} /> Deposit</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-white font-semibold">
                    {r.type === "withdraw" ? (
                      `₹ ${Number(r.amount ?? 0).toLocaleString("en-IN")}`
                    ) : (
                      <span>{r.amount ? `₹ ${Number(r.amount).toLocaleString("en-IN")} • ` : ""}UTR: {r.utr}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-white/70 min-w-[250px] whitespace-normal break-words" title={r.bank_details}>
                    {r.bank_details || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-1 rounded text-xs font-semibold ${
                        r.status === "pending"
                          ? "bg-amber-500/10 text-amber-400"
                          : r.status === "approved"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : "bg-rose-500/10 text-rose-400"
                      }`}
                    >
                      {r.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {r.status === "pending" && (
                      <>
                        <button
                          onClick={() => updateStatus(r.id, "approved")}
                          disabled={busyId === r.id}
                          className="p-1.5 bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/40 rounded transition disabled:opacity-40"
                          title="Approve"
                        >
                          <Check size={16} />
                        </button>
                        <button
                          onClick={() => updateStatus(r.id, "rejected")}
                          disabled={busyId === r.id}
                          className="p-1.5 bg-rose-500/20 text-rose-400 hover:bg-rose-500/40 rounded transition disabled:opacity-40"
                          title="Reject"
                        >
                          <X size={16} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

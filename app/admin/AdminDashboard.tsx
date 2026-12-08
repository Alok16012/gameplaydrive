"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Users,
  UserCheck,
  Shield,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  Gamepad2,
  TrendingUp,
  Bell,
  Clock,
  RefreshCw,
  ChevronRight,
  AlertTriangle,
  Coins,
} from "lucide-react";
import { type Account, downline, ROLE_LABEL } from "../lib/hierarchy";
import { apiFetch, supabase } from "../lib/supabase";
import type { AdminCtx } from "./adminTypes";
import { fmtDateTime, fmtINR } from "./adminTypes";
import { PageHeader, SectionCard, StatCard, StatusBadge } from "./AdminUi";

interface LedgerRow {
  id: number;
  user_id: string;
  amount: number;
  balance_after: number;
  kind: string;
  note: string | null;
  created_at: string;
}

interface PayReqRow {
  id: string;
  type: "deposit" | "withdraw";
  amount: number;
  status: "pending" | "approved" | "rejected";
  created_at: string;
}

export function AdminDashboard({ me, accounts, go, onOpenDetails }: AdminCtx) {
  const [recentTx, setRecentTx] = useState<LedgerRow[]>([]);
  const [payReqs, setPayReqs] = useState<PayReqRow[]>([]);
  const [onlineCount, setOnlineCount] = useState<number>(0);
  const [botCount, setBotCount] = useState<number>(0);
  const [alertsCount, setAlertsCount] = useState<{ win: number; ip: number }>({ win: 0, ip: 0 });
  const [tableFeesTotal, setTableFeesTotal] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  const visibleAccounts = useMemo(() => (me.role === "superadmin" ? accounts : downline(accounts, me.id)), [accounts, me]);
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const players = useMemo(() => visibleAccounts.filter((a) => a.role === "player"), [visibleAccounts]);
  const activePlayers = useMemo(() => players.filter((a) => a.status === "Active"), [players]);
  const frozenPlayers = useMemo(() => players.filter((a) => a.status !== "Active"), [players]);
  const admins = useMemo(() => visibleAccounts.filter((a) => a.role === "admin"), [visibleAccounts]);
  const agents = useMemo(() => visibleAccounts.filter((a) => a.role === "agent"), [visibleAccounts]);

  const playerWalletTotal = useMemo(() => players.reduce((s, a) => s + a.coins, 0), [players]);
  const staffWalletTotal = useMemo(() => [...admins, ...agents].reduce((s, a) => s + a.coins, 0), [admins, agents]);

  const loadDashboard = async () => {
    setLoading(true);
    const sb = supabase();
    const cutoff = new Date(Date.now() - 35_000).toISOString();

    const [txRes, prRes, presRes, botRes, feeRes, winRes, ipRes] = await Promise.all([
      sb.from("ledger").select("id,user_id,amount,balance_after,kind,note,created_at").order("created_at", { ascending: false }).limit(200),
      sb.from("payment_requests").select("id,type,amount,status,created_at").order("created_at", { ascending: false }).limit(300),
      sb.from("presence").select("user_id", { count: "exact", head: true }).gte("seen_at", cutoff),
      me.role === "superadmin" ? sb.from("bots").select("id", { count: "exact", head: true }).eq("active", true) : Promise.resolve({ count: 0 }),
      sb.from("table_fees").select("fee").limit(500),
      apiFetch("/api/win-alerts?days=7").then((r) => r.json()).catch(() => ({ rows: [] })),
      apiFetch("/api/ip-alerts?hours=24").then((r) => r.json()).catch(() => ({ clusters: [] })),
    ]);

    if (txRes.data) setRecentTx(txRes.data as LedgerRow[]);
    if (prRes.data) setPayReqs(prRes.data as PayReqRow[]);
    setOnlineCount(presRes.count ?? 0);
    setBotCount((botRes as { count?: number | null }).count ?? 0);
    if (feeRes.data) {
      setTableFeesTotal((feeRes.data as { fee: number }[]).reduce((s, r) => s + Number(r.fee || 0), 0));
    }
    setAlertsCount({
      win: Array.isArray(winRes?.rows) ? winRes.rows.length : 0,
      ip: Array.isArray(ipRes?.clusters) ? ipRes.clusters.length : 0,
    });
    setLoading(false);
  };

  useEffect(() => {
    loadDashboard();
  }, [me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const payStats = useMemo(() => {
    let pendingDep = 0;
    let pendingDepAmt = 0;
    let pendingWdr = 0;
    let pendingWdrAmt = 0;
    let approvedDep = 0;
    let approvedWdr = 0;
    for (const r of payReqs) {
      if (r.status === "pending") {
        if (r.type === "deposit") {
          pendingDep++;
          pendingDepAmt += Number(r.amount || 0);
        } else {
          pendingWdr++;
          pendingWdrAmt += Number(r.amount || 0);
        }
      } else if (r.status === "approved") {
        if (r.type === "deposit") approvedDep += Number(r.amount || 0);
        else approvedWdr += Number(r.amount || 0);
      }
    }
    return { pendingDep, pendingDepAmt, pendingWdr, pendingWdrAmt, approvedDep, approvedWdr };
  }, [payReqs]);

  const finance = useMemo(() => {
    let deposits = 0;
    let withdrawals = 0;
    let bets = 0;
    let payouts = 0;
    for (const r of recentTx) {
      const amt = Math.abs(Number(r.amount || 0));
      if (r.kind === "transfer_in" || r.kind === "mint") deposits += amt;
      else if (r.kind === "transfer_out" || r.kind === "burn") withdrawals += amt;
      else if (r.kind === "bet") bets += amt;
      else if (r.kind === "win" || r.kind === "refund") payouts += amt;
    }
    const netRevenue = bets - payouts;
    return { deposits, withdrawals, bets, payouts, netRevenue };
  }, [recentTx]);

  const txLabel = (kind: string) => {
    switch (kind) {
      case "mint":
        return { text: "Coins Minted", tone: "green" as const };
      case "burn":
        return { text: "Coins Deducted", tone: "red" as const };
      case "transfer_in":
        return { text: "Deposit / Credit", tone: "green" as const };
      case "transfer_out":
        return { text: "Withdrawal / Debit", tone: "red" as const };
      case "bet":
        return { text: "Game Bet", tone: "amber" as const };
      case "win":
        return { text: "Game Win", tone: "green" as const };
      case "refund":
        return { text: "Refund", tone: "blue" as const };
      default:
        return { text: kind, tone: "gray" as const };
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${me.name}`}
        subtitle={`${ROLE_LABEL[me.role]} Dashboard • Clear overview of players, wallets, games, and financial health`}
        right={
          <button
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 border border-blue-400/25 transition"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      />

      {/* Row 1: People & Pending Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Players"
          value={players.length.toLocaleString("en-IN")}
          hint={`${activePlayers.length} active • ${frozenPlayers.length} frozen`}
          icon={<Users size={20} />}
          tone="blue"
          onClick={() => go("players")}
        />
        <StatCard
          label="Active Players"
          value={activePlayers.length.toLocaleString("en-IN")}
          hint={`${onlineCount} online right now`}
          icon={<UserCheck size={20} />}
          tone="green"
          onClick={() => go("players")}
        />
        <StatCard
          label="Admins & Agents"
          value={(admins.length + agents.length).toLocaleString("en-IN")}
          hint={`${admins.length} Admins • ${agents.length} Agents`}
          icon={<Shield size={20} />}
          tone="blue"
          onClick={() => go("staff")}
        />
        <StatCard
          label="Pending Requests"
          value={`${payStats.pendingDep + payStats.pendingWdr}`}
          hint={`${payStats.pendingDep} deposits (${fmtINR(payStats.pendingDepAmt)}) • ${payStats.pendingWdr} withdrawals`}
          icon={<Clock size={20} />}
          tone={payStats.pendingDep + payStats.pendingWdr > 0 ? "amber" : "slate"}
          onClick={() => go(payStats.pendingDep >= payStats.pendingWdr ? "deposits" : "withdrawals")}
        />
      </div>

      {/* Row 2: Wallet Balances & Game Activity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Player Wallets"
          value={fmtINR(playerWalletTotal)}
          hint="Total balance currently held by all players"
          icon={<Wallet size={20} />}
          tone="blue"
          onClick={() => go("players")}
        />
        <StatCard
          label="Staff Wallets"
          value={fmtINR(staffWalletTotal)}
          hint="Total balance held by Admins & Agents"
          icon={<Coins size={20} />}
          tone="slate"
          onClick={() => go("staff")}
        />
        <StatCard
          label="Your Wallet"
          value={me.role === "superadmin" ? "Unlimited (Mint)" : fmtINR(me.coins)}
          hint={me.role === "superadmin" ? "Super Admin can mint & distribute coins" : "Available balance for transfers"}
          icon={<Wallet size={20} />}
          tone="green"
          onClick={() => go("balance_adjustments")}
        />
        <StatCard
          label="Game Activity"
          value={`${onlineCount} Live`}
          hint={me.role === "superadmin" ? `${botCount} active bots • ${recentTx.filter((r) => r.kind === "bet").length} recent bets` : `${recentTx.filter((r) => r.kind === "bet").length} recent bets`}
          icon={<Gamepad2 size={20} />}
          tone="blue"
          onClick={() => go("live_games")}
        />
      </div>

      {/* Row 3: Financial Summary (Plain-English Explanations) */}
      <SectionCard
        title="Financial Summary (Recent 200 Ledger Entries)"
        subtitle="Every amount is separated and explained clearly so you can track cashflow at a glance."
        right={
          <button onClick={() => go("report_pl")} className="text-xs font-semibold text-blue-300 hover:text-blue-200 inline-flex items-center gap-1">
            Full P&amp;L Report <ChevronRight size={14} />
          </button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#091029] border border-emerald-500/20 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-300/75">
              <ArrowDownLeft size={14} className="text-emerald-400" /> Deposits / Credits
            </div>
            <div className="text-lg font-bold text-emerald-400 mt-1 tabular-nums">{fmtINR(finance.deposits)}</div>
            <p className="text-[11px] text-slate-400 mt-1">Approved deposits &amp; coins added to wallets ({fmtINR(payStats.approvedDep)} via requests).</p>
          </div>
          <div className="rounded-xl bg-[#091029] border border-rose-500/20 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-300/75">
              <ArrowUpRight size={14} className="text-rose-400" /> Withdrawals / Debits
            </div>
            <div className="text-lg font-bold text-rose-400 mt-1 tabular-nums">{fmtINR(finance.withdrawals)}</div>
            <p className="text-[11px] text-slate-400 mt-1">Approved withdrawals &amp; coins removed ({fmtINR(payStats.approvedWdr)} via requests).</p>
          </div>
          <div className="rounded-xl bg-[#091029] border border-blue-500/20 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-300/75">
              <Gamepad2 size={14} className="text-blue-400" /> Total Bets (Turnover)
            </div>
            <div className="text-lg font-bold text-white mt-1 tabular-nums">{fmtINR(finance.bets)}</div>
            <p className="text-[11px] text-slate-400 mt-1">Total stake placed by players across all games.</p>
          </div>
          <div className="rounded-xl bg-[#091029] border border-amber-500/20 p-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-300/75">
              <Coins size={14} className="text-amber-400" /> Payouts &amp; Commissions
            </div>
            <div className="text-lg font-bold text-amber-300 mt-1 tabular-nums">{fmtINR(finance.payouts)}</div>
            <p className="text-[11px] text-slate-400 mt-1">Wins + refunds paid to players. Private table fees: {fmtINR(tableFeesTotal)}.</p>
          </div>
          <div className={`rounded-xl bg-[#091029] border p-4 ${finance.netRevenue >= 0 ? "border-emerald-500/30" : "border-rose-500/30"}`}>
            <div className="flex items-center gap-1.5 text-xs text-slate-300/75">
              <TrendingUp size={14} className={finance.netRevenue >= 0 ? "text-emerald-400" : "text-rose-400"} /> Net House Revenue
            </div>
            <div className={`text-lg font-bold mt-1 tabular-nums ${finance.netRevenue >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {finance.netRevenue >= 0 ? "+" : ""}{fmtINR(finance.netRevenue)}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Total Bets minus Total Payouts (positive = house profit).</p>
          </div>
        </div>
      </SectionCard>

      {/* Row 4: Important Alerts + Latest Players / Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Important Alerts */}
        <SectionCard
          title="Important Alerts"
          subtitle="Items that need your attention"
          right={
            <button onClick={() => go("sec_alerts")} className="text-xs font-semibold text-blue-300 hover:text-blue-200">
              View All
            </button>
          }
        >
          <div className="space-y-3">
            <button
              onClick={() => go("deposits")}
              className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-amber-500/20 hover:border-amber-400/40 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-400 grid place-items-center shrink-0">
                  <ArrowDownLeft size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Pending Deposits</div>
                  <div className="text-xs text-slate-400 truncate">{fmtINR(payStats.pendingDepAmt)} waiting approval</div>
                </div>
              </div>
              <StatusBadge tone={payStats.pendingDep > 0 ? "amber" : "green"}>{payStats.pendingDep}</StatusBadge>
            </button>

            <button
              onClick={() => go("withdrawals")}
              className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-rose-500/20 hover:border-rose-400/40 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-rose-500/15 text-rose-400 grid place-items-center shrink-0">
                  <ArrowUpRight size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Pending Withdrawals</div>
                  <div className="text-xs text-slate-400 truncate">{fmtINR(payStats.pendingWdrAmt)} waiting payout</div>
                </div>
              </div>
              <StatusBadge tone={payStats.pendingWdr > 0 ? "red" : "green"}>{payStats.pendingWdr}</StatusBadge>
            </button>

            <button
              onClick={() => go("sec_alerts")}
              className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-blue-500/20 hover:border-blue-400/40 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-blue-500/15 text-blue-400 grid place-items-center shrink-0">
                  <Bell size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Risk &amp; IP Alerts</div>
                  <div className="text-xs text-slate-400 truncate">{alertsCount.win} big wins • {alertsCount.ip} shared IPs</div>
                </div>
              </div>
              <StatusBadge tone={alertsCount.win + alertsCount.ip > 0 ? "amber" : "green"}>
                {alertsCount.win + alertsCount.ip}
              </StatusBadge>
            </button>

            <button
              onClick={() => go("sec_restrictions")}
              className="w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#091029] border border-slate-600/25 hover:border-blue-400/40 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-slate-500/15 text-slate-300 grid place-items-center shrink-0">
                  <AlertTriangle size={17} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Frozen Accounts</div>
                  <div className="text-xs text-slate-400 truncate">Manage locked/restricted IDs</div>
                </div>
              </div>
              <StatusBadge tone={frozenPlayers.length > 0 ? "red" : "gray"}>{frozenPlayers.length}</StatusBadge>
            </button>
          </div>
        </SectionCard>

        {/* Recent Transactions */}
        <div className="lg:col-span-2">
          <SectionCard
            title="Recent Transactions"
            subtitle="Latest wallet credits, debits, bets, and payouts"
            right={
              <button onClick={() => go("wallet_txns")} className="text-xs font-semibold text-blue-300 hover:text-blue-200 inline-flex items-center gap-1">
                All Transactions <ChevronRight size={14} />
              </button>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-blue-400/15">
                    <th className="py-2.5 pr-3">Account</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Balance After</th>
                    <th className="py-2.5 pl-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-400/10">
                  {recentTx.slice(0, 8).map((tx) => {
                    const acc = accMap.get(tx.user_id);
                    const lbl = txLabel(tx.kind);
                    const positive = tx.amount >= 0;
                    return (
                      <tr key={tx.id} className="hover:bg-white/[0.03] transition">
                        <td className="py-3 pr-3">
                          {acc ? (
                            <button onClick={() => onOpenDetails(acc)} className="text-left hover:underline">
                              <div className="font-medium text-white">{acc.name}</div>
                              <div className="text-xs text-slate-400">{acc.code}</div>
                            </button>
                          ) : (
                            <span className="text-slate-400 text-xs">{tx.user_id.slice(0, 8)}</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <StatusBadge tone={lbl.tone}>{lbl.text}</StatusBadge>
                        </td>
                        <td className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${positive ? "text-emerald-400" : "text-rose-400"}`}>
                          {positive ? "+" : "-"}{fmtINR(Math.abs(tx.amount))}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-200 tabular-nums whitespace-nowrap">
                          {fmtINR(tx.balance_after)}
                        </td>
                        <td className="py-3 pl-3 text-right text-xs text-slate-400 whitespace-nowrap">
                          {fmtDateTime(tx.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && recentTx.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No transactions found yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

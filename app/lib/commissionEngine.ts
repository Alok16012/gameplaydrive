/**
 * Pure Commission & Private Table Accounting Engine (Proportionate Admin Distribution).
 * Mirrors the exact PostgreSQL logic in migration 132_commission_accounting.sql.
 */

export type CommissionGameType = "teen-patti" | "rummy13" | "rummy21";

export interface GameParticipantInput {
  playerId: string;
  playerName?: string;
  playerCode?: string;
  adminId: string;
  adminName?: string;
  adminCode?: string;
  role?: string;
  contribution: number;
  isBot?: boolean;
}

export interface AdminDistributionResult {
  adminId: string;
  adminName: string;
  adminCode: string;
  role: string;
  contribution: number;
  sharePct: number;
  commissionAmount: number;
}

export interface GameSettlementResult {
  gameId: string;
  gameType: CommissionGameType;
  status: "settled" | "cancelled" | "refunded";
  totalEligiblePot: number;
  commissionRate: number;
  totalCommission: number;
  grossWinnerPayout: number;
  netWinnerPayout: number;
  distributions: AdminDistributionResult[];
}

export function calculateGameCommission(params: {
  gameId: string;
  gameType: CommissionGameType;
  commissionRate: number;
  participants: GameParticipantInput[];
  status?: "settled" | "cancelled" | "refunded";
}): GameSettlementResult {
  const status = params.status ?? "settled";
  const rate = Math.max(0, Math.min(50, params.commissionRate));

  if (status === "cancelled" || status === "refunded") {
    return {
      gameId: params.gameId,
      gameType: params.gameType,
      status,
      totalEligiblePot: 0,
      commissionRate: rate,
      totalCommission: 0,
      grossWinnerPayout: 0,
      netWinnerPayout: 0,
      distributions: [],
    };
  }

  // Filter strictly to participating real players with positive contributions
  const eligible = params.participants.filter((p) => !p.isBot && p.contribution > 0 && p.adminId);
  const totalEligiblePot = eligible.reduce((sum, p) => sum + Math.floor(p.contribution), 0);

  if (totalEligiblePot <= 0) {
    return {
      gameId: params.gameId,
      gameType: params.gameType,
      status: "settled",
      totalEligiblePot: 0,
      commissionRate: rate,
      totalCommission: 0,
      grossWinnerPayout: 0,
      netWinnerPayout: 0,
      distributions: [],
    };
  }

  const totalCommission = Math.floor((totalEligiblePot * rate) / 100);
  const grossWinnerPayout = totalEligiblePot;
  const netWinnerPayout = Math.max(0, grossWinnerPayout - totalCommission);

  // Combine multiple players belonging to the same admin
  const byAdmin = new Map<
    string,
    { adminId: string; adminName: string; adminCode: string; role: string; contribution: number }
  >();
  for (const p of eligible) {
    const c = Math.floor(p.contribution);
    const cur = byAdmin.get(p.adminId);
    if (cur) {
      cur.contribution += c;
    } else {
      byAdmin.set(p.adminId, {
        adminId: p.adminId,
        adminName: p.adminName || p.adminId,
        adminCode: p.adminCode || "",
        role: p.role || "admin",
        contribution: c,
      });
    }
  }

  // Largest Remainder (Hamilton) method so sum(distributions) === totalCommission
  const rows = [...byAdmin.values()].map((a) => {
    const exact = (totalCommission * a.contribution) / totalEligiblePot;
    const floorVal = Math.floor(exact);
    return {
      ...a,
      floorVal,
      rem: exact - floorVal,
      commissionAmount: floorVal,
    };
  });

  const sumFloor = rows.reduce((s, r) => s + r.floorVal, 0);
  let leftover = Math.max(0, totalCommission - sumFloor);

  const ranked = [...rows].sort((a, b) => {
    if (b.rem !== a.rem) return b.rem - a.rem;
    if (b.contribution !== a.contribution) return b.contribution - a.contribution;
    return a.adminId.localeCompare(b.adminId);
  });

  for (const r of ranked) {
    if (leftover <= 0) break;
    r.commissionAmount += 1;
    leftover -= 1;
  }

  const distributions: AdminDistributionResult[] = rows
    .sort((a, b) => b.contribution - a.contribution)
    .map((r) => ({
      adminId: r.adminId,
      adminName: r.adminName,
      adminCode: r.adminCode,
      role: r.role,
      contribution: r.contribution,
      sharePct: Number(((r.contribution / totalEligiblePot) * 100).toFixed(2)),
      commissionAmount: r.commissionAmount,
    }));

  return {
    gameId: params.gameId,
    gameType: params.gameType,
    status: "settled",
    totalEligiblePot,
    commissionRate: rate,
    totalCommission,
    grossWinnerPayout,
    netWinnerPayout,
    distributions,
  };
}

export function calculatePrivateTableFee(params: {
  mode: "fixed" | "percent";
  value: number;
  baseStake?: number;
  tableStarted: boolean;
}): number {
  if (!params.tableStarted) return 0;
  const val = Math.max(0, params.value);
  if (params.mode === "percent") {
    return Math.floor((Math.max(0, params.baseStake ?? 0) * val) / 100);
  }
  return Math.floor(val);
}

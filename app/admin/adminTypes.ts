import type { Account, Role } from "../lib/hierarchy";

export type AdminSection =
  | "dashboard"
  | "players"
  | "staff"
  | "deposits"
  | "withdrawals"
  | "wallet_txns"
  | "balance_adjustments"
  | "game_management"
  | "live_games"
  | "game_history"
  | "current_bets"
  | "private_tables"
  | "report_statement"
  | "report_pl"
  | "report_player_wl"
  | "report_turnover"
  | "report_commission"
  | "report_agent"
  | "report_game"
  | "sec_restrictions"
  | "sec_logins"
  | "sec_audit"
  | "sec_alerts"
  | "set_games"
  | "set_commission"
  | "set_permissions"
  | "set_system";

export type NavGroup = "MAIN" | "WALLET" | "GAMES" | "REPORTS" | "SECURITY" | "SETTINGS";

export interface RolePermissions {
  canCreateAgent: boolean;
  canCreatePlayer: boolean;
  canApprovePayments: boolean;
  canAdjustBalance: boolean;
  canViewReports: boolean;
  canManageLocks: boolean;
}

export interface AdminPermissionsConfig {
  admin: RolePermissions;
  agent: RolePermissions;
  overrides: Record<string, Partial<RolePermissions>>;
}

export interface CommissionPayoutRecord {
  id: string;
  accountId: string;
  accountName: string;
  accountCode: string;
  role: string;
  amount: number;
  note: string;
  paidBy: string;
  paidAt: string;
}

export interface CommissionSettingsConfig {
  gameRates: Record<string, number>;
  accountRates: Record<string, number>;
  payouts: CommissionPayoutRecord[];
}

export interface AdminCtx {
  me: Account;
  accounts: Account[];
  reload: () => Promise<void>;
  go: (s: AdminSection) => void;
  permissions: RolePermissions;
  onOpenDetails: (acc: Account) => void;
}

export const DEFAULT_ROLE_PERMS: Record<Role, RolePermissions> = {
  superadmin: {
    canCreateAgent: true,
    canCreatePlayer: true,
    canApprovePayments: true,
    canAdjustBalance: true,
    canViewReports: true,
    canManageLocks: true,
  },
  admin: {
    canCreateAgent: true,
    canCreatePlayer: true,
    canApprovePayments: true,
    canAdjustBalance: true,
    canViewReports: true,
    canManageLocks: true,
  },
  agent: {
    canCreateAgent: false,
    canCreatePlayer: true,
    canApprovePayments: true,
    canAdjustBalance: true,
    canViewReports: true,
    canManageLocks: false,
  },
  player: {
    canCreateAgent: false,
    canCreatePlayer: false,
    canApprovePayments: false,
    canAdjustBalance: false,
    canViewReports: false,
    canManageLocks: false,
  },
};

export function resolvePermissions(me: Account, cfg: AdminPermissionsConfig | null): RolePermissions {
  if (me.role === "superadmin") return DEFAULT_ROLE_PERMS.superadmin;
  const base = me.role === "admin" ? { ...DEFAULT_ROLE_PERMS.admin, ...(cfg?.admin || {}) } : { ...DEFAULT_ROLE_PERMS.agent, ...(cfg?.agent || {}) };
  const ov = cfg?.overrides?.[me.id] || {};
  return { ...base, ...ov };
}

export const fmtINR = (n: number) => `₹ ${Math.round(n).toLocaleString("en-IN")}`;
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

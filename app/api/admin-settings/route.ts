import { insertRow, selectOne, upsertRow, userFromToken } from "../../lib/server/supabaseAdmin";

interface Profile {
  id: string;
  role: "superadmin" | "admin" | "agent" | "player";
  name: string;
  code: string;
  status: string;
}

const DEFAULT_COMMISSION = {
  gameRates: {
    cricket: 2.0,
    "teen-patti": 3.0,
    rummy: 5.0,
    poker: 4.0,
    ludo: 5.0,
    aviator: 2.5,
    roulette: 2.0,
    blackjack: 2.0,
    "andar-bahar": 2.5,
    matka: 3.0,
    jili: 2.0,
    "nine-wickets": 2.0,
  } as Record<string, number>,
  accountRates: {} as Record<string, number>,
  payouts: [] as {
    id: string;
    accountId: string;
    accountName: string;
    accountCode: string;
    role: string;
    amount: number;
    note: string;
    paidBy: string;
    paidAt: string;
  }[],
};

const DEFAULT_PERMISSIONS = {
  admin: {
    canCreateAgent: true,
    canCreatePlayer: true,
    canApprovePayments: true,
    canAdjustBalance: true,
    canViewReports: true,
    canManageLocks: true,
  },
  agent: {
    canCreatePlayer: true,
    canApprovePayments: true,
    canAdjustBalance: true,
    canViewReports: true,
    canManageLocks: false,
  },
  overrides: {} as Record<string, Record<string, boolean>>,
};

export async function GET(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const actor = token ? await userFromToken(token) : null;
  if (!actor) return Response.json({ error: "Please sign in again" }, { status: 401 });

  const me = await selectOne<Profile>("profiles", `select=id,role,name,code,status&id=eq.${actor.id}`);
  if (!me || me.role === "player" || me.status !== "active") {
    return Response.json({ error: "Not allowed" }, { status: 403 });
  }

  const [commRow, permRow] = await Promise.all([
    selectOne<{ value: typeof DEFAULT_COMMISSION }>("app_settings", "key=eq.commission_settings").catch(() => null),
    selectOne<{ value: typeof DEFAULT_PERMISSIONS }>("app_settings", "key=eq.admin_permissions").catch(() => null),
  ]);

  return Response.json({
    commission: {
      gameRates: { ...DEFAULT_COMMISSION.gameRates, ...(commRow?.value?.gameRates || {}) },
      accountRates: commRow?.value?.accountRates || {},
      payouts: Array.isArray(commRow?.value?.payouts) ? commRow!.value.payouts : [],
    },
    permissions: {
      admin: { ...DEFAULT_PERMISSIONS.admin, ...(permRow?.value?.admin || {}) },
      agent: { ...DEFAULT_PERMISSIONS.agent, ...(permRow?.value?.agent || {}) },
      overrides: permRow?.value?.overrides || {},
    },
  });
}

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const actor = token ? await userFromToken(token) : null;
  if (!actor) return Response.json({ error: "Please sign in again" }, { status: 401 });

  const me = await selectOne<Profile>("profiles", `select=id,role,name,code,status&id=eq.${actor.id}`);
  if (!me || me.role !== "superadmin" || me.status !== "active") {
    return Response.json({ error: "Only active Super Admin can update system settings" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const { type } = body as { type?: string };

  if (type === "commission_rates") {
    const prevRow = await selectOne<{ value: typeof DEFAULT_COMMISSION }>("app_settings", "key=eq.commission_settings").catch(() => null);
    const prev = prevRow?.value || DEFAULT_COMMISSION;
    const next = {
      gameRates: body.gameRates ?? prev.gameRates,
      accountRates: body.accountRates ?? prev.accountRates,
      payouts: Array.isArray(prev.payouts) ? prev.payouts : [],
    };
    await upsertRow("app_settings", { key: "commission_settings", value: next });
    await insertRow("audit_log", {
      actor_id: me.id,
      actor_name: `${me.name} (${me.code})`,
      action: "Commission Rates Updated",
      before: JSON.stringify({ gameRates: prev.gameRates, accountRatesCount: Object.keys(prev.accountRates || {}).length }),
      after: JSON.stringify({ gameRates: next.gameRates, accountRatesCount: Object.keys(next.accountRates || {}).length }),
    }).catch(() => {});
    return Response.json({ ok: true, commission: next });
  }

  if (type === "commission_payout") {
    const { accountId, accountName, accountCode, role, amount, note } = body as {
      accountId: string;
      accountName: string;
      accountCode: string;
      role: string;
      amount: number;
      note?: string;
    };
    if (!accountId || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return Response.json({ error: "Valid account and positive amount required" }, { status: 400 });
    }
    const prevRow = await selectOne<{ value: typeof DEFAULT_COMMISSION }>("app_settings", "key=eq.commission_settings").catch(() => null);
    const prev = prevRow?.value || DEFAULT_COMMISSION;
    const record = {
      id: `CP-${Date.now().toString(36).toUpperCase()}`,
      accountId,
      accountName: accountName || "Staff",
      accountCode: accountCode || "",
      role: role || "agent",
      amount: Math.round(Number(amount)),
      note: (note || "Commission settlement").trim(),
      paidBy: `${me.name} (${me.code})`,
      paidAt: new Date().toISOString(),
    };
    const next = {
      gameRates: { ...DEFAULT_COMMISSION.gameRates, ...(prev.gameRates || {}) },
      accountRates: prev.accountRates || {},
      payouts: [record, ...(Array.isArray(prev.payouts) ? prev.payouts : [])].slice(0, 500),
    };
    await upsertRow("app_settings", { key: "commission_settings", value: next });
    await insertRow("audit_log", {
      actor_id: me.id,
      actor_name: `${me.name} (${me.code})`,
      action: `Commission Paid to ${accountName} (${accountCode})`,
      before: "Payable",
      after: `₹ ${record.amount.toLocaleString("en-IN")} (${record.note})`,
    }).catch(() => {});
    return Response.json({ ok: true, record, commission: next });
  }

  if (type === "permissions") {
    const prevRow = await selectOne<{ value: typeof DEFAULT_PERMISSIONS }>("app_settings", "key=eq.admin_permissions").catch(() => null);
    const prev = prevRow?.value || DEFAULT_PERMISSIONS;
    const next = {
      admin: { ...DEFAULT_PERMISSIONS.admin, ...(body.admin || {}) },
      agent: { ...DEFAULT_PERMISSIONS.agent, ...(body.agent || {}) },
      overrides: body.overrides ?? prev.overrides ?? {},
    };
    await upsertRow("app_settings", { key: "admin_permissions", value: next });
    await insertRow("audit_log", {
      actor_id: me.id,
      actor_name: `${me.name} (${me.code})`,
      action: "Role Permissions Updated",
      before: JSON.stringify({ admin: prev.admin, agent: prev.agent }),
      after: JSON.stringify({ admin: next.admin, agent: next.agent }),
    }).catch(() => {});
    return Response.json({ ok: true, permissions: next });
  }

  return Response.json({ error: "Unknown settings type" }, { status: 400 });
}

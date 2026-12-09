import { insertRow, rpc, selectAll, selectOne, upsertRow, userFromToken } from "../../lib/server/supabaseAdmin";

interface Profile {
  id: string;
  role: "superadmin" | "admin" | "agent" | "player";
  name: string;
  code: string;
  status: string;
}

const DEFAULT_SETTINGS = {
  id: 1,
  game_rates: { "teen-patti": 10, rummy13: 10, rummy21: 10 },
  private_table_fee_mode: "fixed" as "fixed" | "percent",
  private_table_fee_value: 50,
  private_table_admin_share_pct: 0,
  turnover_commission_enabled: false,
};

export async function GET(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const actor = token ? await userFromToken(token) : null;
  if (!actor) return Response.json({ error: "Please sign in again" }, { status: 401 });

  const me = await selectOne<Profile>("profiles", `select=id,role,name,code,status&id=eq.${actor.id}`);
  if (!me || me.role === "player" || me.status !== "active") {
    return Response.json({ error: "Not allowed" }, { status: 403 });
  }

  try {
    const [settings, rateHistory, wallets, gameTxns, commLedger, privateFees, payouts] = await Promise.all([
      selectOne<typeof DEFAULT_SETTINGS>("commission_settings", "id=eq.1"),
      selectAll<Record<string, unknown>>("commission_rate_history", "order=created_at.desc&limit=100"),
      selectAll<Record<string, unknown>>(
        "admin_commission_wallets",
        me.role === "superadmin" ? "order=total_earned.desc" : `admin_id=eq.${me.id}`
      ),
      selectAll<Record<string, unknown>>("game_commission_transactions", "order=created_at.desc&limit=300"),
      selectAll<Record<string, unknown>>(
        "commission_ledger",
        me.role === "superadmin" ? "order=created_at.desc&limit=300" : `admin_id=eq.${me.id}&order=created_at.desc&limit=300`
      ),
      selectAll<Record<string, unknown>>("private_table_fee_ledger", "order=created_at.desc&limit=300"),
      selectAll<Record<string, unknown>>(
        "commission_payouts",
        me.role === "superadmin" ? "order=created_at.desc&limit=300" : `recipient_id=eq.${me.id}&order=created_at.desc&limit=300`
      ),
    ]);

    return Response.json({
      migrationRequired: false,
      settings: settings ?? DEFAULT_SETTINGS,
      rateHistory,
      wallets,
      gameTransactions: gameTxns,
      commissionLedger: commLedger,
      privateTableFees: privateFees,
      payouts,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/commission_settings|game_commission_transactions|does not exist/i.test(msg)) {
      return Response.json({
        migrationRequired: true,
        settings: DEFAULT_SETTINGS,
        rateHistory: [],
        wallets: [],
        gameTransactions: [],
        commissionLedger: [],
        privateTableFees: [],
        payouts: [],
      });
    }
    return Response.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const actor = token ? await userFromToken(token) : null;
  if (!actor) return Response.json({ error: "Please sign in again" }, { status: 401 });

  const me = await selectOne<Profile>("profiles", `select=id,role,name,code,status&id=eq.${actor.id}`);
  if (!me || me.role !== "superadmin" || me.status !== "active") {
    return Response.json({ error: "Only active Super Admin can perform commission operations" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const { action } = body as { action?: string };

  if (action === "update_settings") {
    const prev = (await selectOne<typeof DEFAULT_SETTINGS>("commission_settings", "id=eq.1").catch(() => null)) ?? DEFAULT_SETTINGS;
    const nextGameRates = {
      "teen-patti": Number(body.game_rates?.["teen-patti"] ?? prev.game_rates["teen-patti"] ?? 10),
      rummy13: Number(body.game_rates?.rummy13 ?? prev.game_rates.rummy13 ?? 10),
      rummy21: Number(body.game_rates?.rummy21 ?? prev.game_rates.rummy21 ?? 10),
    };
    const nextMode = body.private_table_fee_mode === "percent" ? "percent" : "fixed";
    const nextVal = Math.max(0, Number(body.private_table_fee_value ?? prev.private_table_fee_value ?? 50));
    const nextShare = Math.max(0, Math.min(100, Number(body.private_table_admin_share_pct ?? prev.private_table_admin_share_pct ?? 0)));
    const nextTurnover = Boolean(body.turnover_commission_enabled ?? prev.turnover_commission_enabled);

    for (const [k, v] of Object.entries(nextGameRates)) {
      if (!Number.isFinite(v) || v < 0 || v > 50) {
        return Response.json({ error: `Invalid commission rate for ${k} (must be 0–50%)` }, { status: 400 });
      }
    }

    await upsertRow("commission_settings", {
      id: 1,
      game_rates: nextGameRates,
      private_table_fee_mode: nextMode,
      private_table_fee_value: nextVal,
      private_table_admin_share_pct: nextShare,
      turnover_commission_enabled: nextTurnover,
      updated_by: me.id,
      updated_at: new Date().toISOString(),
    });

    // Log individual rate changes in commission_rate_history
    const historyRows: Record<string, unknown>[] = [];
    for (const k of ["teen-patti", "rummy13", "rummy21"] as const) {
      if (Number(prev.game_rates?.[k] ?? 10) !== nextGameRates[k]) {
        historyRows.push({
          setting_type: "game_rate",
          game_key: k,
          old_value: `${prev.game_rates?.[k] ?? 10}%`,
          new_value: `${nextGameRates[k]}%`,
          changed_by: me.id,
          changed_by_name: `${me.name} (${me.code})`,
        });
      }
    }
    if (prev.private_table_fee_mode !== nextMode || Number(prev.private_table_fee_value) !== nextVal) {
      historyRows.push({
        setting_type: "private_table_fee",
        game_key: "private_tables",
        old_value: `${prev.private_table_fee_mode}:${prev.private_table_fee_value}`,
        new_value: `${nextMode}:${nextVal}`,
        changed_by: me.id,
        changed_by_name: `${me.name} (${me.code})`,
      });
    }
    if (historyRows.length > 0) {
      await insertRow("commission_rate_history", historyRows).catch(() => {});
    }

    // Sync Teen Patti & Rummy rake in app_settings.games so new games pick up the updated rate
    try {
      const gamesRow = await selectOne<{ value: Record<string, Record<string, unknown>> }>("app_settings", "key=eq.games");
      const gVal = gamesRow?.value ?? {};
      const updatedGames = {
        ...gVal,
        "teen-patti": { ...(gVal["teen-patti"] || { enabled: true, turn: 15 }), rake: nextGameRates["teen-patti"] },
        rummy: { ...(gVal.rummy || { enabled: true, turn: 30 }), rake: nextGameRates.rummy13 },
      };
      await upsertRow("app_settings", { key: "games", value: updatedGames });
    } catch {
      // Non-fatal if app_settings.games doesn't exist yet
    }

    await insertRow("audit_log", {
      actor_id: me.id,
      actor_name: `${me.name} (${me.code})`,
      action: "Commission Settings Updated",
      before: JSON.stringify({ game_rates: prev.game_rates, fee: `${prev.private_table_fee_mode}:${prev.private_table_fee_value}` }),
      after: JSON.stringify({ game_rates: nextGameRates, fee: `${nextMode}:${nextVal}` }),
    }).catch(() => {});

    return Response.json({ ok: true });
  }

  if (action === "pay_commission") {
    const { recipientId, amount, creditWallet, note, idempotencyKey } = body as {
      recipientId: string;
      amount: number;
      creditWallet?: boolean;
      note?: string;
      idempotencyKey?: string;
    };
    const res = await rpc<Record<string, unknown>>("pay_admin_commission", {
      p_recipient_id: recipientId,
      p_amount: Math.round(Number(amount)),
      p_credit_wallet: creditWallet !== false,
      p_note: note || "Commission payout",
      p_paid_by: me.id,
      p_paid_by_name: `${me.name} (${me.code})`,
      p_idempotency_key: idempotencyKey || null,
    });
    return Response.json(res);
  }

  if (action === "reverse_game_commission") {
    const { gameId, reason } = body as { gameId: string; reason?: string };
    const res = await rpc<Record<string, unknown>>("reverse_game_commission", {
      p_game_id: gameId,
      p_reason: reason || "Game refunded by Super Admin",
    });
    return Response.json(res);
  }

  if (action === "refund_private_table_fee") {
    const { tableId, reason } = body as { tableId: string; reason?: string };
    const res = await rpc<Record<string, unknown>>("refund_private_table_fee", {
      p_table_id: tableId,
      p_reason: reason || "Table cancelled/error refund",
    });
    return Response.json(res);
  }

  return Response.json({ error: "Unknown action" }, { status: 400 });
}

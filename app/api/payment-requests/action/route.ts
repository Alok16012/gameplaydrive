import { patchReturning, patchRow, rpc, selectOne, userIdFromToken } from "../../../lib/server/supabaseAdmin";

interface ProfileRow {
  id: string;
  code: string;
  name: string;
  role: "superadmin" | "admin" | "agent" | "player";
  parent_id: string | null;
  status: string;
}

interface PaymentReqRow {
  id: string;
  user_id: string;
  type: "deposit" | "withdraw";
  amount: number | null;
  utr: string | null;
  bank_details: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  updated_at: string;
}

async function canManage(actor: ProfileRow, targetId: string): Promise<boolean> {
  if (actor.role === "superadmin") return true;
  let curId: string | null = targetId;
  for (let i = 0; i < 5 && curId; i++) {
    const p: ProfileRow | null = await selectOne<ProfileRow>("profiles", `select=id,parent_id&id=eq.${curId}`);
    if (!p) return false;
    if (p.parent_id === actor.id) return true;
    curId = p.parent_id;
  }
  return false;
}

/**
 * POST /api/payment-requests/action
 * Body: { id: string, status: "approved" | "rejected" }
 * Atomically approves or rejects a deposit/withdrawal request, deducting or crediting wallets + ledger once.
 */
export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  const actorId = token ? await userIdFromToken(token) : null;
  if (!actorId) return Response.json({ error: "Please sign in again" }, { status: 401 });

  const actor = await selectOne<ProfileRow>("profiles", `select=id,code,name,role,parent_id,status&id=eq.${actorId}`);
  if (!actor || actor.status !== "active" || actor.role === "player") {
    return Response.json({ error: "Not authorized" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { id?: string; status?: string };
  const id = String(body.id ?? "").trim();
  const status = body.status === "approved" || body.status === "rejected" ? body.status : null;
  if (!id || !status) return Response.json({ error: "Invalid request parameters" }, { status: 400 });

  const existing = await selectOne<PaymentReqRow>("payment_requests", `select=*&id=eq.${encodeURIComponent(id)}`);
  if (!existing) return Response.json({ error: "Payment request not found" }, { status: 404 });
  if (existing.status !== "pending") {
    return Response.json({ error: `Request already ${existing.status}` }, { status: 409 });
  }

  if (!(await canManage(actor, existing.user_id))) {
    return Response.json({ error: "Not authorized to manage this player's request" }, { status: 403 });
  }

  const target = await selectOne<ProfileRow>("profiles", `select=id,code,name,role,parent_id,status&id=eq.${existing.user_id}`);
  if (!target) return Response.json({ error: "Player account not found" }, { status: 404 });

  const amt = Math.floor(Number(existing.amount ?? 0));
  if (existing.type === "withdraw" && !(amt > 0)) {
    return Response.json({ error: "Invalid withdrawal amount" }, { status: 400 });
  }

  // Atomically claim the request while still 'pending' so concurrent/duplicate clicks can never process it twice.
  const updatedRows = await patchReturning<PaymentReqRow>(
    "payment_requests",
    `id=eq.${encodeURIComponent(id)}&status=eq.pending`,
    { status, updated_at: new Date().toISOString() },
  );
  const updated = updatedRows[0];
  if (!updated) {
    return Response.json({ error: "This request has already been processed" }, { status: 409 });
  }

  if (status === "rejected") {
    return Response.json({ ok: true, status: "rejected", request: updated });
  }

  const txRef = existing.id.slice(0, 8).toUpperCase();

  try {
    if (existing.type === "withdraw") {
      const playerKind = actor.role === "superadmin" ? "burn" : "transfer_out";
      const newPlayerBal = await rpc<number | null>("wallet_move", {
        p_uid: existing.user_id,
        p_amount: -amt,
        p_kind: playerKind,
        p_note: `Withdrawal • Request #${txRef}`,
      });
      if (newPlayerBal === null) {
        await patchRow("payment_requests", `id=eq.${encodeURIComponent(id)}`, {
          status: "pending",
          updated_at: new Date().toISOString(),
        }).catch(() => {});
        return Response.json({ error: "Insufficient coin balance in user's wallet" }, { status: 400 });
      }
      if (actor.role !== "superadmin") {
        await rpc<number | null>("wallet_move", {
          p_uid: actor.id,
          p_amount: amt,
          p_kind: "transfer_in",
          p_note: `Withdrawal from ${target.code} • Request #${txRef}`,
        });
      }
      return Response.json({ ok: true, status: "approved", balance: newPlayerBal, txRef, request: updated });
    }

    // Deposit approval
    let newPlayerBal: number | null = null;
    if (amt > 0) {
      if (actor.role !== "superadmin") {
        const newActorBal = await rpc<number | null>("wallet_move", {
          p_uid: actor.id,
          p_amount: -amt,
          p_kind: "transfer_out",
          p_note: `Deposit to ${target.code} • Request #${txRef}`,
        });
        if (newActorBal === null) {
          await patchRow("payment_requests", `id=eq.${encodeURIComponent(id)}`, {
            status: "pending",
            updated_at: new Date().toISOString(),
          }).catch(() => {});
          return Response.json({ error: "You do not have enough coins to approve this deposit" }, { status: 400 });
        }
      }
      newPlayerBal = await rpc<number | null>("wallet_move", {
        p_uid: existing.user_id,
        p_amount: amt,
        p_kind: actor.role === "superadmin" ? "mint" : "transfer_in",
        p_note: `Deposit${existing.utr ? ` • UTR ${existing.utr}` : ""} • Request #${txRef}`,
      });
    }
    return Response.json({ ok: true, status: "approved", balance: newPlayerBal, txRef, request: updated });
  } catch (e) {
    // Revert to pending if wallet update threw unexpectedly
    await patchRow("payment_requests", `id=eq.${encodeURIComponent(id)}`, {
      status: "pending",
      updated_at: new Date().toISOString(),
    }).catch(() => {});
    return Response.json({ error: e instanceof Error ? e.message : "Failed to process payment request" }, { status: 500 });
  }
}

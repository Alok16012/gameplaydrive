-- 130: Approving or rejecting a payment request is one transaction.
--
-- /api/payment-requests/action claimed the request (pending -> approved) and then moved the coins with separate
-- calls. If the second call failed — the network, a timeout, the server being recycled — coins were lost or made:
--   * deposit: the agent's coins were taken, the player's credit failed, and the request was put back to pending
--     (the agent pays again on the next try); or the route died in between and the request stayed approved with
--     no coins given.
--   * withdrawal: the player's coins were taken and the agent's credit was never checked.
--   * a deposit for an account with no wallet row was marked approved without crediting anyone.
--
-- payment_request_decide() does the check, the claim and both coin moves together: either all of it happens or
-- none of it. Expected refusals come back as { error: <code> } without changing anything; anything unexpected
-- raises and rolls the whole thing back, so the request simply stays pending. Server only (service role).

begin;

create or replace function public.payment_request_decide(p_id uuid, p_actor uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  req payment_requests;
  actor profiles;
  target profiles;
  amt bigint;
  ref text;
  bal bigint;
  super boolean;
begin
  if p_status not in ('approved', 'rejected') then return jsonb_build_object('error', 'invalid'); end if;
  select * into actor from profiles where id = p_actor;
  if actor.id is null or actor.status::text <> 'active' or actor.role::text = 'player' then return jsonb_build_object('error', 'forbidden'); end if;
  super := actor.role::text = 'superadmin';

  -- The row lock is the claim: a second click (or a second admin) waits here and then finds it already decided.
  select * into req from payment_requests where id = p_id for update;
  if req.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if req.status <> 'pending' then return jsonb_build_object('error', 'already', 'status', req.status); end if;
  if not (super or public.is_ancestor(actor.id, req.user_id)) then return jsonb_build_object('error', 'forbidden'); end if;
  select * into target from profiles where id = req.user_id;
  if target.id is null then return jsonb_build_object('error', 'no_account'); end if;

  amt := floor(coalesce(req.amount, 0))::bigint;
  ref := upper(left(req.id::text, 8));

  if p_status = 'approved' then
    if req.type = 'withdraw' then
      if amt <= 0 then return jsonb_build_object('error', 'invalid_amount'); end if;
      bal := public.wallet_move(req.user_id, -amt, case when super then 'burn' else 'transfer_out' end, 'Withdrawal • Request #' || ref);
      if bal is null then return jsonb_build_object('error', 'insufficient'); end if; -- nothing has changed yet
      if not super then
        if public.wallet_move(actor.id, amt, 'transfer_in', 'Withdrawal from ' || target.code || ' • Request #' || ref) is null then
          raise exception 'Could not credit the approving account';
        end if;
      end if;
    elsif amt > 0 then -- deposit
      if not super then
        if public.wallet_move(actor.id, -amt, 'transfer_out', 'Deposit to ' || target.code || ' • Request #' || ref) is null then
          return jsonb_build_object('error', 'actor_insufficient'); -- nothing has changed yet
        end if;
      end if;
      bal := public.wallet_move(req.user_id, amt, case when super then 'mint' else 'transfer_in' end,
        'Deposit' || case when coalesce(req.utr, '') <> '' then ' • UTR ' || req.utr else '' end || ' • Request #' || ref);
      if bal is null then raise exception 'Could not credit the player''s wallet'; end if; -- rolls the agent's debit back
    end if;
  end if;

  update payment_requests set status = p_status, updated_at = now() where id = p_id returning * into req;
  return jsonb_build_object('ok', true, 'status', p_status, 'balance', bal, 'tx_ref', ref, 'request', to_jsonb(req));
end;
$$;
revoke all on function public.payment_request_decide(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.payment_request_decide(uuid, uuid, text) to service_role;

commit;
notify pgrst, 'reload schema';

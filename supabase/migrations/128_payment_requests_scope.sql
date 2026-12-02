-- 128: Payment requests are visible to the player and the player's own upline only, and cannot be edited from a browser.
--
-- The policies from 032 let every admin and agent SELECT and UPDATE every request on the site — every player's bank
-- details and UTR, and (straight through the REST API, past /api/payment-requests/action) the amount, the owner and
-- the status of any request. A player could insert a row with any status, and as many rows as they liked.
--
-- Now:
--   * read: your own requests, or those of accounts you manage (can_manage: the Super Admin, or an account above
--     the player) — the same rule /api/payment-requests/action already applies before approving.
--   * insert: your own, status pending, a positive amount if one is given, at most 5 pending at a time.
--   * update / delete: nobody from a browser. Approving and rejecting goes through the server route (service role),
--     which moves the coins.
--   * the table's blanket grants to anon / authenticated are cut down to what the policies use.

begin;

/** How many of the caller's requests are still waiting (for the insert policy; definer so the policy doesn't recurse). */
create or replace function public.my_pending_payment_requests() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from payment_requests where user_id = auth.uid() and status = 'pending';
$$;
revoke execute on function public.my_pending_payment_requests() from public, anon;
grant execute on function public.my_pending_payment_requests() to authenticated;

drop policy if exists "Users can view their own payment requests" on public.payment_requests;
drop policy if exists "Users can insert their own payment requests" on public.payment_requests;
drop policy if exists "Admins and agents can view all payment requests" on public.payment_requests;
drop policy if exists "Admins and agents can update payment requests" on public.payment_requests;
drop policy if exists "own or downline payment requests" on public.payment_requests;
drop policy if exists "own pending payment request" on public.payment_requests;

create policy "own or downline payment requests" on public.payment_requests for select to authenticated
  using (user_id = auth.uid() or public.can_manage(user_id));

create policy "own pending payment request" on public.payment_requests for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and (amount is null or (amount > 0 and amount <= 100000000))
    and public.my_pending_payment_requests() < 5
  );

revoke all on public.payment_requests from anon, authenticated;
grant select, insert on public.payment_requests to authenticated;

commit;
notify pgrst, 'reload schema';

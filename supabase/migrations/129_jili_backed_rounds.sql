-- 129: A JILI / Matka round only pays for the stake the wallet actually covered.
--
-- A launch tells SoftAPI the player's balance but does not hold the coins. jili_settle then took each round's stake
-- from the wallet "if it was there" and credited the whole win either way. So a player could launch with 10,000
-- coins, move them out of the wallet (another game, 9Wickets, a withdrawal, a friend's private table) and keep
-- playing the JILI session: losing rounds cost nothing, winning rounds paid stake + profit.
--
-- Now the stake has to be in the wallet when the round is settled:
--   * covered in full (the normal case — the wallet follows the provider balance round by round): exactly as before.
--   * not covered: the round counts for the covered part only — that part of the stake is taken and the win is paid
--     in the same proportion (nothing covered, nothing paid). The rest is recorded as shortfall, as before.
-- Also recorded per notice, for hardening the callback next: whether it came encrypted, and from which address.

begin;

alter table public.jili_tx add column if not exists enc boolean;
alter table public.jili_tx add column if not exists src_ip text;

drop function if exists public.jili_settle(text, bigint, text, text, text, numeric, numeric, numeric, text);
create or replace function public.jili_settle(
  p_serial text, p_member bigint, p_game_uid text, p_game_name text, p_round text, p_bet numeric, p_win numeric,
  p_credit numeric, p_label text default 'JILI', p_enc boolean default null, p_ip text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid; c numeric; bal bigint; avail numeric; after numeric; newbal bigint; short bigint := 0;
  bl bigint; wl bigint; note text; rid text;
begin
  if p_serial is null or p_serial = '' then raise exception 'serial_number missing'; end if;
  if exists (select 1 from jili_tx where serial = p_serial) then return jsonb_build_object('duplicate', true); end if;
  select user_id, carry into uid, c from jili_players where num = p_member for update;
  if uid is null then raise exception 'unknown member %', p_member; end if;
  p_bet := greatest(coalesce(p_bet, 0), 0); p_win := greatest(coalesce(p_win, 0), 0);
  select coins into bal from wallets where user_id = uid for update;
  if bal is null then raise exception 'no wallet for member %', p_member; end if;

  -- The wallet holds whole coins; the fraction of a coin is carried (jili_players.carry). Together they are what
  -- the player really has to stake.
  avail := bal + coalesce(c, 0);
  if p_bet <= avail then
    after := avail - p_bet + p_win;
  else
    after := case when p_bet > 0 then p_win * (avail / p_bet) else p_win end; -- the covered share of the stake, and of the win
    short := ceil(p_bet - avail)::bigint;
  end if;
  newbal := floor(after)::bigint;
  update jili_players set carry = after - newbal where num = p_member;

  rid := coalesce(nullif(regexp_replace(coalesce(p_round, ''), '[^0-9]', '', 'g'), ''), regexp_replace(p_serial, '[^0-9]', '', 'g'));
  note := coalesce(nullif(trim(p_label), ''), 'JILI') || ' • ' || coalesce(nullif(trim(p_game_name), ''), 'Game ' || coalesce(p_game_uid, '')) || ' • Round #' || coalesce(nullif(rid, ''), '0');

  -- Two ledger lines as before: the stake (whole coins, never more than the wallet had) and what came back.
  bl := least(ceil(p_bet)::bigint, bal);
  wl := newbal - bal + bl;
  if bl > 0 then insert into ledger (user_id, amount, balance_after, kind, note) values (uid, -bl, bal - bl, 'bet', note || ' • Bet'); end if;
  if wl > 0 then insert into ledger (user_id, amount, balance_after, kind, note) values (uid, wl, newbal, 'win', note || ' • Win'); end if;
  if newbal <> bal then update wallets set coins = newbal, updated_at = now() where user_id = uid; end if;

  insert into jili_tx (serial, user_id, game_uid, game_name, game_round, bet, win, credit, coins_change, shortfall, enc, src_ip)
  values (p_serial, uid, p_game_uid, p_game_name, p_round, p_bet, p_win, p_credit, newbal - bal, short, p_enc, left(p_ip, 64));
  return jsonb_build_object('ok', true, 'balance', newbal, 'coins_change', newbal - bal, 'shortfall', short);
end;
$$;
revoke all on function public.jili_settle(text, bigint, text, text, text, numeric, numeric, numeric, text, boolean, text) from public, anon, authenticated;
grant execute on function public.jili_settle(text, bigint, text, text, text, numeric, numeric, numeric, text, boolean, text) to service_role;

commit;
notify pgrst, 'reload schema';

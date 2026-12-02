-- 125: Ludo and Chess against the computer — the server decides whether a game can be won, before it starts.
--
-- These two games run in the browser and settled through game_bet / game_payout. game_payout only checked that the
-- payout was no more than the open stake × 2–6: it never knew whether the player had won, so any signed-in player
-- could call game_bet then game_payout straight from a script and mint coins (and the keys "poker" / "teen patti" /
-- anything else worked too, though no screen uses them any more).
--
-- Now:
--   * game_bet only takes an entry for Ludo or Chess. It draws the game's outcome there and then (get_outcome_mode:
--     the Win/Loss control and the RTP, as before) and keeps it on the stake. The stake amount and the number of
--     players are fixed BEFORE the draw, and the draw is made once — it can't be re-rolled or picked after the fact.
--   * 4-player Ludo pays twice what a 2-player game pays, so it is winnable half as often (the RTP share in
--     get_outcome_mode is worked out for a 2× prize). A player the Super Admin set to force_win keeps every game.
--   * game_stake_mode() tells the browser the drawn outcome after the entry is paid, so the dice / the computer's
--     strength lean the same way (they already did, from a separate draw that could disagree with the payout).
--   * game_payout pays a win only on a stake drawn winnable, up to stake × players × (1 − platform fee); a refund
--     (Chess draw) only on a winnable stake, up to the stake. Calling it on a losing stake is refused.
-- So whatever a modified browser sends, the expected return of a stake is the RTP — the same as honest play.

begin;

alter table public.game_stakes add column if not exists mode text;
alter table public.game_stakes add column if not exists seats int;

drop function if exists public.game_bet(bigint, text);
create or replace function public.game_bet(amount bigint, p_note text, p_seats int default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me profiles := public.current_profile();
  bal bigint;
  g text := public.game_key(p_note);
  n int;
  m text;
begin
  if me.id is null then raise exception 'Your account is not active'; end if;
  if amount <= 0 or amount > 1000000 then raise exception 'Invalid amount'; end if;
  if g not in ('ludo', 'chess') or p_note !~* '•\s*entry' then raise exception 'Invalid bet'; end if;
  -- Admin controls: game switched off, bet size limits and the player's daily limit.
  perform public.game_guard(g, amount, true);
  perform public.check_bet_room(me.id, amount);

  -- Players at the table: Chess 2; Ludo 2 or 4 (an older app that doesn't say is taken as 4, the rarer winner).
  n := case when g = 'ludo' and coalesce(p_seats, 4) <> 2 then 4 else 2 end;
  m := coalesce(public.get_outcome_mode(me.id, g), 'fair');
  if n = 4 and m = 'force_win' and random() < 0.5
     and coalesce((select value -> 'players' ->> me.id::text from app_settings where key = 'outcome_control'), '') <> 'force_win' then
    m := 'force_loss';
  end if;

  update wallets set coins = coins - amount, updated_at = now()
    where user_id = me.id and coins >= amount returning coins into bal;
  if bal is null then raise exception 'Not enough coins'; end if;
  insert into ledger (user_id, amount, balance_after, kind, note) values (me.id, -amount, bal, 'bet', p_note);
  -- A new game closes the last one's unpaid stake (that game was lost or given up).
  update game_stakes set settled = true where user_id = me.id and game = g and not settled;
  insert into game_stakes (user_id, game, amount, mode, seats) values (me.id, g, amount, m, n);
  return bal;
end;
$$;

/** The outcome drawn for the caller's game in progress ('force_win' / 'force_loss' / 'fair'), or null with none. */
create or replace function public.game_stake_mode(p_game text) returns text
language sql stable security definer set search_path = public as $$
  select s.mode from game_stakes s
   where s.user_id = auth.uid() and s.game = lower(trim(p_game)) and not s.settled
     and s.created_at > now() - interval '3 hours'
   order by s.id desc limit 1;
$$;

create or replace function public.game_payout(amount bigint, p_note text, p_kind text default 'win') returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me profiles := public.current_profile();
  bal bigint;
  g text := public.game_key(p_note);
  st game_stakes;
  fee numeric;
  cap bigint;
begin
  if me.id is null then raise exception 'Your account is not active'; end if;
  if amount <= 0 or p_kind not in ('win', 'refund') then raise exception 'Invalid payout'; end if;

  select * into st from game_stakes
   where user_id = me.id and game = g and not settled and created_at > now() - interval '3 hours'
   order by id desc limit 1 for update;
  if not found then raise exception 'Payout rejected'; end if;

  if st.mode is null then
    -- A game that was already running when this migration went in: the old cap, once.
    cap := case when p_kind = 'refund' then st.amount else floor(st.amount * public.game_max_mult(g)) end;
  elsif st.mode = 'force_loss' then
    raise exception 'Payout rejected';
  elsif p_kind = 'refund' then
    cap := st.amount;
  else
    fee := least(25, greatest(0, coalesce((public.game_cfg(g) ->> 'rake')::numeric, 10))) / 100;
    cap := floor(st.amount * st.seats * (1 - fee));
  end if;
  if amount > cap then raise exception 'Payout rejected'; end if;

  update game_stakes set settled = true where user_id = me.id and game = g and not settled;
  update wallets set coins = coins + amount, updated_at = now() where user_id = me.id returning coins into bal;
  insert into ledger (user_id, amount, balance_after, kind, note) values (me.id, amount, bal, p_kind, p_note);
  return bal;
end;
$$;

revoke execute on function public.game_bet(bigint, text, int), public.game_payout(bigint, text, text), public.game_stake_mode(text) from public, anon;
grant execute on function public.game_bet(bigint, text, int), public.game_payout(bigint, text, text), public.game_stake_mode(text) to authenticated;

commit;
notify pgrst, 'reload schema';

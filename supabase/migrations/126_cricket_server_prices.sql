-- 126: Cricket bets are priced by the server.
--
-- place_sport_bet took the odds, the runner and the market from the browser and only checked 0 < rate <= 1000. A
-- script could LAY at odds 1.0000001 (exposure rounds to 0 coins, profit = the whole stake: a free bet, on a runner
-- name that doesn't even exist) or BACK the favourite at 1001 for a 1000x payout, and collect when the Super Admin
-- declared the match.
--
-- Now the bet has to be Match Odds on a match that is in the odds feed, on one of its runners, at that runner's
-- current price (anything else: "Odds changed to …", which the screen already handles), with a real liability.
-- The screen only ever placed Match Odds bets at the shown price, so nothing changes for players.

begin;

create or replace function public.place_sport_bet(
  p_sport text, p_event_id text, p_event_name text, p_market_type text, p_market_name text,
  p_runner_name text, p_bet_type text, p_odds numeric, p_line numeric, p_stake bigint
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me profiles := public.current_profile();
  rate numeric;
  v_exposure bigint;
  v_profit bigint;
  bal bigint;
  new_id bigint;
  feed jsonb;
  ev jsonb;
  runner jsonb;
  price numeric;
begin
  if me.id is null then raise exception 'Your account is not active'; end if;
  if not coalesce((public.game_cfg('cricket') ->> 'enabled')::boolean, true) then raise exception 'Cricket is closed for maintenance'; end if;
  if p_stake is null or p_stake < 100 or p_stake > 500000 then raise exception 'Invalid stake'; end if;
  if p_bet_type not in ('BACK', 'LAY') then raise exception 'Invalid bet type'; end if;
  if p_market_type not in ('MATCH_ODDS', 'BOOKMAKER', 'FANCY', 'TIE', 'TOSS') then raise exception 'Invalid market'; end if;
  if coalesce(trim(p_event_id), '') = '' or coalesce(trim(p_market_name), '') = '' or coalesce(trim(p_runner_name), '') = '' then
    raise exception 'Invalid bet';
  end if;
  if p_market_type = 'FANCY' and p_line is null then raise exception 'Invalid fancy line'; end if;

  -- Bookmaker rates are quoted per 100 (e.g. 85 = 0.85 profit per coin); exchange odds are decimal.
  -- The price is the server's, not the browser's: the bet must be on a runner of a match in the odds feed
  -- (odds_cache, written by /api/sports/matches) at that runner's current back / lay price. Only Match Odds has a
  -- server-side price, so that is the only market taken. In play, odds older than 10 minutes are suspended
  -- (the same rule the screen shows, app/lib/server/oddsApi.ts).
  if p_market_type <> 'MATCH_ODDS' or coalesce(p_sport, 'cricket') <> 'cricket' then raise exception 'This market is closed'; end if;
  -- (A database where migration 039 was never run has no odds_cache: no server price, so no bets.)
  if to_regclass('public.odds_cache') is null then raise exception 'This market is closed'; end if;
  execute $q$select data from public.odds_cache where key = 'cricket'$q$ into feed;
  select e into ev from jsonb_array_elements(coalesce(feed -> 'events', '[]'::jsonb)) e where e ->> 'id' = p_event_id limit 1;
  if ev is null then raise exception 'This match is closed'; end if;
  if (ev ->> 'commence')::timestamptz <= now()
     and now() - to_timestamp((feed ->> 'fetchedAt')::numeric / 1000) > interval '10 minutes' then
    raise exception 'This market is suspended right now';
  end if;
  select r into runner from jsonb_array_elements(coalesce(ev -> 'runners', '[]'::jsonb)) r
   where r ->> 'name' = case when p_runner_name = 'The Draw' then 'Draw' else p_runner_name end limit 1;
  if runner is null then raise exception 'Invalid bet'; end if;
  price := (runner ->> case when p_bet_type = 'BACK' then 'back' else 'lay' end)::numeric;
  if price is null or price <= 1 or abs(p_odds - price) > 0.005 then
    raise exception 'Odds changed to % — check and place again', to_char(price, 'FM999990.00');
  end if;
  p_odds := price;

  rate := case when p_market_type = 'BOOKMAKER' then p_odds / 100 else p_odds - 1 end;
  if rate is null or rate <= 0 or rate > 1000 then raise exception 'Invalid odds'; end if;

  if p_bet_type = 'BACK' then
    v_exposure := p_stake;
    v_profit := round(p_stake * rate);
  else
    v_exposure := round(p_stake * rate);
    v_profit := p_stake;
  end if;

  if v_exposure < 1 or v_profit < 1 then raise exception 'Invalid bet'; end if;

  bal := public.wallet_move(me.id, -v_exposure, 'bet',
    upper(coalesce(p_sport, 'cricket')) || ': ' || p_event_name || ' • ' || p_runner_name
    || ' [' || p_bet_type || ' @ ' || p_odds || ' | Stake: ' || p_stake || ']');
  if bal is null then raise exception 'Not enough coins'; end if;

  insert into sport_bets (user_id, sport, event_id, event_name, market_type, market_name, runner_name, bet_type,
                          odds, line, stake, exposure, profit)
  values (me.id, coalesce(p_sport, 'cricket'), p_event_id, p_event_name, p_market_type, p_market_name, p_runner_name,
          p_bet_type, p_odds, p_line, p_stake, v_exposure, v_profit)
  returning id into new_id;

  return jsonb_build_object('id', new_id, 'balance', bal, 'exposure', v_exposure, 'profit', v_profit);
end;
$$;

revoke execute on function public.place_sport_bet(text, text, text, text, text, text, text, numeric, numeric, bigint) from public, anon;
grant execute on function public.place_sport_bet(text, text, text, text, text, text, text, numeric, numeric, bigint) to authenticated;

commit;
notify pgrst, 'reload schema';

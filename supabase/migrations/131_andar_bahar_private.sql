-- 131: Andar Bahar private tables.
--
-- A player opens a table and shares its 6-letter code; up to 6 players sit at it. The dealer is the house: every
-- round all players bet Andar or Bahar against it, on the same cards. The whole table lives here in the database,
-- like Ludo's private tables: the browser only shows it and sends bets.
--
--   round:   betting (15 s) -> dealing (the cards are decided and every bet is settled at once, then shown one by
--            one) -> result (5 s) -> next round. Nobody "runs" the table: whichever player's screen asks for the
--            state next moves it on (ab_state / ab_bet lock the table row and call ab_advance).
--   money:   a bet leaves the wallet when it is placed. A winning bet gets its stake back plus the winnings less the
--            commission (Game Config -> Andar Bahar -> platform fee, 10% unless set): 100 on the winning side
--            returns 190. A losing bet is the dealer's.
--   dealer:  the commission alone gives the house 5% of everything staked. On top of that the table plays to the
--            RTP set for Andar Bahar (house_rtp, 91% unless set): in a share of rounds (rtp_mode) the side with less
--            money on it wins. A game-wide or global force_win / force_loss in Win-Loss control applies to every
--            round. Per-player settings can't apply here: all six players share one deal.
--   report:  every round with bets writes a table_fees line (stake in, paid out, commission), so the tables show
--            in Reports -> Private Tables fees.

begin;

create table if not exists public.ab_tables (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host uuid references public.profiles (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'closed')),
  round_no int not null default 0,
  phase text not null default 'waiting' check (phase in ('waiting', 'betting', 'dealing', 'result')),
  phase_ends timestamptz,
  cards jsonb,                 -- { joker, andar: [], bahar: [] } from the deal on
  winner text,                 -- 'andar' | 'bahar'
  deal_ms int,                 -- how long the deal takes to show
  hist text[] not null default '{}', -- last winners, newest first
  version bigint not null default 0, -- bumps on every change, so a slow reply is never shown over a newer one
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ab_seats (
  table_id uuid not null references public.ab_tables (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seat int not null check (seat between 0 and 5),
  name text not null,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (table_id, user_id),
  unique (table_id, seat)
);
create index if not exists ab_seats_user_idx on public.ab_seats (user_id);
create table if not exists public.ab_bets (
  id bigint generated always as identity primary key,
  table_id uuid not null references public.ab_tables (id) on delete cascade,
  round_no int not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  side text not null check (side in ('andar', 'bahar')),
  amount bigint not null check (amount > 0),
  payout bigint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ab_bets_round_idx on public.ab_bets (table_id, round_no);
create index if not exists ab_bets_user_idx on public.ab_bets (user_id, created_at desc);
alter table public.ab_tables enable row level security;
alter table public.ab_seats enable row level security;
alter table public.ab_bets enable row level security;
revoke all on public.ab_tables, public.ab_seats, public.ab_bets from anon, authenticated;

-- The fee log takes Andar Bahar rounds too.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.table_fees'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%game%' loop
    execute format('alter table public.table_fees drop constraint %I', c);
  end loop;
  alter table public.table_fees add constraint table_fees_game_check
    check (game in ('rummy', 'rummy21', 'teen-patti', 'poker', 'ludo', 'chess', 'andar-bahar'));
end $$;

create or replace function public.ab_code() returns text language plpgsql volatile set search_path = public as $$
declare c text; chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    c := (select string_agg(substr(chars, 1 + floor(random() * length(chars))::int, 1), '') from generate_series(1, 6));
    exit when not exists (select 1 from ab_tables where code = c);
  end loop;
  return c;
end;
$$;

/** The commission on winnings, as a fraction (Game Config platform fee for Andar Bahar; 10% unless set). */
create or replace function public.ab_fee() returns numeric language sql stable security definer set search_path = public as $$
  select least(25, greatest(0, coalesce((public.game_cfg('andar-bahar') ->> 'rake')::numeric, 10))) / 100;
$$;

/** What a winning stake returns: the stake plus the winnings less the commission, in whole coins. */
create or replace function public.ab_pays(p_amount bigint) returns bigint language sql stable security definer set search_path = public as $$
  select p_amount + floor(p_amount * (1 - public.ab_fee()))::bigint;
$$;

/** A full deal that ends on p_winner: the joker, then cards to Andar and Bahar in turn until the joker's rank comes
 *  up — between the 7th and the 20th card, as the single-player game deals it. */
create or replace function public.ab_deal(p_winner text) returns jsonb
language plpgsql volatile set search_path = public as $$
declare
  d jsonb := public.new_deck();
  joker jsonb := d -> 0;
  hit jsonb; other jsonb := '[]'; k int; n int;
  andar jsonb := '[]'; bahar jsonb := '[]';
begin
  -- Andar takes cards 1, 3, 5…, Bahar 2, 4, 6…
  n := case when p_winner = 'andar' then 2 * (3 + floor(random() * 7)::int) + 1 else 2 * (4 + floor(random() * 7)::int) end;
  for k in 1 .. 51 loop
    if (d -> k ->> 'r') = (joker ->> 'r') then hit := coalesce(hit, d -> k); else other := other || jsonb_build_array(d -> k); end if;
  end loop;
  for k in 1 .. n loop
    if k % 2 = 1 then andar := andar || jsonb_build_array(case when k = n then hit else other -> (k - 1) end);
    else bahar := bahar || jsonb_build_array(case when k = n then hit else other -> (k - 1) end);
    end if;
  end loop;
  return jsonb_build_object('joker', joker, 'andar', andar, 'bahar', bahar);
end;
$$;

/** Move a table on as far as the clock allows. The caller holds the row lock and saves the result. */
create or replace function public.ab_advance(t public.ab_tables) returns public.ab_tables
language plpgsql volatile security definer set search_path = public as $$
declare
  a bigint; b bigint; pay_a bigint; pay_b bigint; mode text; ctrl jsonb; n int; ms int; k int;
  r record; paid bigint; fee bigint; label text;
begin
  for step in 1 .. 4 loop
    if t.phase = 'waiting' then
      exit when not exists (select 1 from ab_seats where table_id = t.id);
      t.round_no := t.round_no + 1; t.phase := 'betting'; t.phase_ends := now() + interval '15 seconds';
      t.cards := null; t.winner := null; t.deal_ms := null;

    elsif t.phase = 'betting' and now() >= t.phase_ends then
      select coalesce(sum(amount) filter (where side = 'andar'), 0), coalesce(sum(amount) filter (where side = 'bahar'), 0),
             coalesce(sum(public.ab_pays(amount)) filter (where side = 'andar'), 0), coalesce(sum(public.ab_pays(amount)) filter (where side = 'bahar'), 0)
        into a, b, pay_a, pay_b from ab_bets where table_id = t.id and round_no = t.round_no;

      -- Who the round leans to: a force set for the game or for everything, otherwise the RTP share. A fair deal
      -- returns 50% x (2 - commission) of the stakes.
      select value into ctrl from app_settings where key = 'outcome_control';
      mode := coalesce(nullif(ctrl -> 'games' ->> 'andar-bahar', 'fair'), nullif(public.game_cfg('andar-bahar') ->> 'outcome_mode', 'fair'), nullif(ctrl ->> 'global_mode', 'fair'));
      if mode is null or mode not in ('force_win', 'force_loss') then
        mode := public.rtp_mode('andar-bahar', 50 * (2 - public.ab_fee()), 0);
      end if;
      t.winner := case
        when mode = 'force_loss' and pay_a <> pay_b then case when pay_a < pay_b then 'andar' else 'bahar' end
        when mode = 'force_win' and pay_a <> pay_b then case when pay_a > pay_b then 'andar' else 'bahar' end
        else case when random() < 0.5 then 'andar' else 'bahar' end end;
      t.cards := public.ab_deal(t.winner);

      -- Settle now; the screens show the win once the cards are out.
      label := 'Andar Bahar • Private ' || t.code || ' • Round #' || t.round_no;
      update ab_bets set payout = public.ab_pays(amount) where table_id = t.id and round_no = t.round_no and side = t.winner;
      paid := 0;
      for r in select user_id, sum(payout)::bigint as won from ab_bets where table_id = t.id and round_no = t.round_no and payout > 0 group by user_id loop
        if public.wallet_move(r.user_id, r.won, 'win', label || ' • Win') is null then raise exception 'Could not pay a winner'; end if;
        paid := paid + r.won;
      end loop;
      if a + b > 0 then
        select coalesce(sum(2 * amount - payout), 0) into fee from ab_bets where table_id = t.id and round_no = t.round_no and payout > 0;
        insert into table_fees (game, table_id, code, host, round, stake_in, paid_out, fee)
        values ('andar-bahar', t.id, t.code, t.host, 'Round ' || t.round_no, a + b, paid, fee)
        on conflict (game, table_id, round) do nothing;
      end if;

      -- The deal's length on screen (the same pace as the single-player table).
      n := jsonb_array_length(t.cards -> 'andar') + jsonb_array_length(t.cards -> 'bahar');
      ms := 900 + 1200;
      for k in 0 .. n - 1 loop ms := ms + case when k < 8 then 650 else 380 end; end loop;
      t.deal_ms := ms; t.phase := 'dealing'; t.phase_ends := now() + make_interval(secs => ms / 1000.0);

    elsif t.phase = 'dealing' and now() >= t.phase_ends then
      t.phase := 'result'; t.phase_ends := now() + interval '5 seconds';
      t.hist := (array[t.winner] || t.hist)[1:20];

    elsif t.phase = 'result' and now() >= t.phase_ends then
      delete from ab_seats where table_id = t.id and last_seen < now() - interval '60 seconds'; -- screens that went away
      t.phase := 'waiting'; t.phase_ends := null; t.cards := null; t.winner := null; t.deal_ms := null;

    else
      exit;
    end if;
    t.version := t.version + 1; t.updated_at := now();
  end loop;
  return t;
end;
$$;

create or replace function public.ab_save(t public.ab_tables) returns void
language sql security definer set search_path = public as $$
  update ab_tables set round_no = t.round_no, phase = t.phase, phase_ends = t.phase_ends, cards = t.cards, winner = t.winner,
    deal_ms = t.deal_ms, hist = t.hist, version = t.version, updated_at = t.updated_at where id = t.id;
$$;

/** The table as one player sees it. */
create or replace function public.ab_view(t public.ab_tables, p_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id, 'code', t.code, 'host', t.host = p_uid, 'round', t.round_no, 'phase', t.phase, 'version', t.version,
    'ends_at', t.phase_ends, 'server_now', now(), 'deal_ms', t.deal_ms,
    'cards', t.cards, 'winner', t.winner, 'hist', to_jsonb(t.hist),
    'fee', public.ab_fee() * 100, 'min_bet', coalesce((public.game_cfg('andar-bahar') ->> 'min_bet')::bigint, 10),
    'max_bet', coalesce((public.game_cfg('andar-bahar') ->> 'max_bet')::bigint, 10000),
    'balance', (select coins from wallets where user_id = p_uid),
    'seats', coalesce((select jsonb_agg(jsonb_build_object(
        'seat', s.seat, 'name', s.name, 'me', s.user_id = p_uid,
        'andar', coalesce((select sum(amount) from ab_bets x where x.table_id = t.id and x.round_no = t.round_no and x.user_id = s.user_id and x.side = 'andar'), 0),
        'bahar', coalesce((select sum(amount) from ab_bets x where x.table_id = t.id and x.round_no = t.round_no and x.user_id = s.user_id and x.side = 'bahar'), 0),
        'payout', coalesce((select sum(payout) from ab_bets x where x.table_id = t.id and x.round_no = t.round_no and x.user_id = s.user_id), 0)
      ) order by s.seat) from ab_seats s where s.table_id = t.id), '[]'::jsonb));
$$;

/** Sit the caller down at a table (the lowest free seat); already seated is fine. */
create or replace function public.ab_sit(p_table uuid, me public.profiles) returns void
language plpgsql security definer set search_path = public as $$
declare free int;
begin
  if exists (select 1 from ab_seats where table_id = p_table and user_id = me.id) then
    update ab_seats set last_seen = now() where table_id = p_table and user_id = me.id;
    return;
  end if;
  select g into free from generate_series(0, 5) g where not exists (select 1 from ab_seats where table_id = p_table and seat = g) order by g limit 1;
  if free is null then raise exception 'This table is full (6 players)'; end if;
  delete from ab_seats where user_id = me.id; -- one table at a time; bets already placed elsewhere still settle
  insert into ab_seats (table_id, user_id, seat, name) values (p_table, me.id, free, split_part(coalesce(nullif(trim(me.name), ''), 'Player'), ' ', 1));
end;
$$;

create or replace function public.ab_create_private() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := public.current_profile(); t ab_tables;
begin
  if me.id is null or me.role::text <> 'player' then raise exception 'Only active players can open a table'; end if;
  perform public.game_guard('andar-bahar', 0, false);
  perform public.player_game_guard(me.id, 'andar-bahar');
  insert into ab_tables (code, host) values (public.ab_code(), me.id) returning * into t;
  perform public.ab_sit(t.id, me);
  t := public.ab_advance(t); perform public.ab_save(t);
  return public.ab_view(t, me.id);
end;
$$;

create or replace function public.ab_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := public.current_profile(); t ab_tables;
begin
  if me.id is null or me.role::text <> 'player' then raise exception 'Only active players can join a table'; end if;
  perform public.game_guard('andar-bahar', 0, false);
  perform public.player_game_guard(me.id, 'andar-bahar');
  select * into t from ab_tables where code = upper(trim(coalesce(p_code, ''))) and status = 'open' for update;
  if t.id is null then raise exception 'No table with that code'; end if;
  perform public.ab_sit(t.id, me);
  t := public.ab_advance(t); t.version := t.version + 1; perform public.ab_save(t);
  return public.ab_view(t, me.id);
end;
$$;

create or replace function public.ab_state(p_table uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := public.current_profile(); t ab_tables; v bigint;
begin
  if me.id is null then raise exception 'Your account is not active'; end if;
  select * into t from ab_tables where id = p_table for update;
  if t.id is null then raise exception 'No such table'; end if;
  update ab_seats set last_seen = now() where table_id = t.id and user_id = me.id;
  if not found then raise exception 'You are not at this table'; end if;
  v := t.version;
  t := public.ab_advance(t);
  if t.version <> v then perform public.ab_save(t); end if;
  return public.ab_view(t, me.id);
end;
$$;

create or replace function public.ab_bet(p_table uuid, p_side text, p_amount bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me profiles := public.current_profile(); t ab_tables; cfg jsonb := public.game_cfg('andar-bahar');
  lo bigint := coalesce((cfg ->> 'min_bet')::bigint, 10); hi bigint := coalesce((cfg ->> 'max_bet')::bigint, 10000); mine bigint;
begin
  if me.id is null then raise exception 'Your account is not active'; end if;
  if p_side not in ('andar', 'bahar') or p_amount is null or p_amount <= 0 then raise exception 'Invalid bet'; end if;
  select * into t from ab_tables where id = p_table for update;
  if t.id is null then raise exception 'No such table'; end if;
  update ab_seats set last_seen = now() where table_id = t.id and user_id = me.id;
  if not found then raise exception 'You are not at this table'; end if;
  t := public.ab_advance(t);
  if t.phase <> 'betting' or now() >= t.phase_ends then
    perform public.ab_save(t);
    return public.ab_view(t, me.id) || jsonb_build_object('refused', 'Bets are closed for this round');
  end if;
  if p_amount < lo then raise exception 'Minimum bet here is % coins', lo; end if;
  select coalesce(sum(amount), 0) into mine from ab_bets where table_id = t.id and round_no = t.round_no and user_id = me.id and side = p_side;
  if mine + p_amount > hi then raise exception 'Maximum % coins on one side', hi; end if;
  perform public.game_guard('andar-bahar', 0, false);
  perform public.player_game_guard(me.id, 'andar-bahar');
  perform public.check_bet_room(me.id, p_amount);
  if public.wallet_move(me.id, -p_amount, 'bet', 'Andar Bahar • Private ' || t.code || ' • Round #' || t.round_no || ' • Bet') is null then
    raise exception 'Not enough coins';
  end if;
  insert into ab_bets (table_id, round_no, user_id, side, amount) values (t.id, t.round_no, me.id, p_side, p_amount);
  t.version := t.version + 1; t.updated_at := now();
  perform public.ab_save(t);
  return public.ab_view(t, me.id);
end;
$$;

create or replace function public.ab_leave(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me profiles := public.current_profile();
begin
  if me.id is null then return; end if;
  delete from ab_seats where table_id = p_table and user_id = me.id;
  update ab_tables set version = version + 1, updated_at = now() where id = p_table;
end;
$$;

revoke all on function public.ab_code(), public.ab_fee(), public.ab_pays(bigint), public.ab_deal(text), public.ab_advance(public.ab_tables),
  public.ab_save(public.ab_tables), public.ab_view(public.ab_tables, uuid), public.ab_sit(uuid, public.profiles) from public, anon, authenticated;
revoke all on function public.ab_create_private(), public.ab_join(text), public.ab_state(uuid), public.ab_bet(uuid, text, bigint), public.ab_leave(uuid) from public, anon;
grant execute on function public.ab_create_private(), public.ab_join(text), public.ab_state(uuid), public.ab_bet(uuid, text, bigint), public.ab_leave(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';

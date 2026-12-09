-- ============================================================================
-- Migration 132: Centralized Commission Management & Private Table Accounting
-- ============================================================================
-- Implements:
--   1. Proportionate Admin Distribution for Teen Patti, Rummy 13 Cards & Rummy 21 Cards (default 10%)
--   2. Separate Private Table Fee accounting (fixed or percentage, charged once when table starts)
--   3. Immutable Game Commission Transactions, Commission Ledger & Admin Commission Wallets
--   4. Atomic Payout Management with duplicate-payout prevention & audit trail
--   5. Triggers on tp2_tables & rm_tables for automatic settlement & private table fee collection
-- ============================================================================

-- 1. Commission Settings (singleton id=1)
create table if not exists public.commission_settings (
  id int primary key default 1 check (id = 1),
  game_rates jsonb not null default '{"teen-patti": 10, "rummy13": 10, "rummy21": 10}'::jsonb,
  private_table_fee_mode text not null default 'fixed' check (private_table_fee_mode in ('fixed', 'percent')),
  private_table_fee_value numeric not null default 50 check (private_table_fee_value >= 0),
  private_table_admin_share_pct numeric not null default 0 check (private_table_admin_share_pct >= 0 and private_table_admin_share_pct <= 100),
  turnover_commission_enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.commission_settings (id) values (1) on conflict (id) do nothing;

-- 2. Immutable Rate & Setting Change History
create table if not exists public.commission_rate_history (
  id bigint generated always as identity primary key,
  setting_type text not null,
  game_key text,
  old_value text,
  new_value text,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists commission_rate_history_created_idx on public.commission_rate_history (created_at desc);

-- 3. Admin / Agent Commission Wallets
create table if not exists public.admin_commission_wallets (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  teen_patti_earned bigint not null default 0,
  rummy13_earned bigint not null default 0,
  rummy21_earned bigint not null default 0,
  private_table_earned bigint not null default 0,
  total_earned bigint not null default 0,
  total_paid bigint not null default 0,
  payable_balance bigint not null default 0 check (payable_balance >= 0),
  updated_at timestamptz not null default now()
);

-- 4. Individual Game Commission Transactions (unique game_id prevents duplicate settlement)
create table if not exists public.game_commission_transactions (
  id uuid primary key default gen_random_uuid(),
  tx_ref text not null unique,
  game_id text not null unique,
  game_type text not null check (game_type in ('teen-patti', 'rummy13', 'rummy21')),
  table_id text,
  table_code text,
  total_pot bigint not null default 0,
  commission_rate numeric not null default 10,
  total_commission bigint not null default 0,
  winner_id uuid,
  winner_name text,
  gross_payout bigint not null default 0,
  net_payout bigint not null default 0,
  status text not null default 'settled' check (status in ('settled', 'cancelled', 'refunded')),
  participants jsonb not null default '[]'::jsonb,
  admin_distributions jsonb not null default '[]'::jsonb,
  rate_captured_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists gct_created_idx on public.game_commission_transactions (created_at desc);
create index if not exists gct_game_type_idx on public.game_commission_transactions (game_type, status);

-- 5. Immutable Commission Ledger
create table if not exists public.commission_ledger (
  id bigint generated always as identity primary key,
  tx_ref text not null unique,
  admin_id uuid not null references public.profiles(id) on delete cascade,
  game_id text,
  game_type text,
  entry_type text not null check (entry_type in ('game_commission', 'reversal', 'payout', 'private_table_share')),
  amount bigint not null,
  balance_after bigint not null check (balance_after >= 0),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists commission_ledger_admin_idx on public.commission_ledger (admin_id, created_at desc);

-- 6. Separate Private Table Fee Ledger (unique table_id guarantees 1 charge per table)
create table if not exists public.private_table_fee_ledger (
  id bigint generated always as identity primary key,
  tx_ref text not null unique,
  table_id text not null unique,
  table_code text,
  game_type text not null,
  creator_id uuid references public.profiles(id) on delete set null,
  creator_name text,
  creator_code text,
  fee_mode text not null check (fee_mode in ('fixed', 'percent')),
  fee_rate_or_amount numeric not null,
  fee_amount bigint not null default 0 check (fee_amount >= 0),
  status text not null default 'collected' check (status in ('collected', 'refunded', 'cancelled')),
  platform_account text not null default 'SUPER_ADMIN_PLATFORM',
  note text,
  created_at timestamptz not null default now()
);
create index if not exists ptfl_created_idx on public.private_table_fee_ledger (created_at desc);

-- 7. Commission Payouts
create table if not exists public.commission_payouts (
  id bigint generated always as identity primary key,
  payout_ref text not null unique,
  idempotency_key text unique,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_name text not null,
  recipient_code text not null,
  recipient_role text not null,
  amount bigint not null check (amount > 0),
  previous_payable bigint not null,
  remaining_payable bigint not null check (remaining_payable >= 0),
  credited_to_wallet boolean not null default true,
  note text,
  status text not null default 'paid' check (status in ('paid', 'failed', 'reversed')),
  paid_by uuid references public.profiles(id) on delete set null,
  paid_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists commission_payouts_recipient_idx on public.commission_payouts (recipient_id, created_at desc);

-- Lock down direct table access; all reads/writes go through controlled APIs or RPCs
alter table public.commission_settings enable row level security;
alter table public.commission_rate_history enable row level security;
alter table public.admin_commission_wallets enable row level security;
alter table public.game_commission_transactions enable row level security;
alter table public.commission_ledger enable row level security;
alter table public.private_table_fee_ledger enable row level security;
alter table public.commission_payouts enable row level security;

revoke all on public.commission_settings, public.commission_rate_history, public.admin_commission_wallets,
  public.game_commission_transactions, public.commission_ledger, public.private_table_fee_ledger, public.commission_payouts
  from anon, authenticated;

-- ============================================================================
-- Helper: Get configured commission rate for a game (defaults to 10%)
-- ============================================================================
create or replace function public.get_game_commission_rate(p_game_type text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((game_rates ->> p_game_type)::numeric, 10)
  from public.commission_settings where id = 1;
$$;

-- ============================================================================
-- Atomic Game Commission Settlement (Proportionate Admin Distribution)
-- ============================================================================
create or replace function public.settle_game_commission(
  p_game_id text,
  p_game_type text,
  p_table_id text,
  p_table_code text,
  p_total_pot bigint,
  p_commission_rate numeric,
  p_winner_id uuid,
  p_winner_name text,
  p_participants jsonb,
  p_status text default 'settled'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing record;
  v_tx_ref text;
  v_rate numeric := coalesce(p_commission_rate, public.get_game_commission_rate(p_game_type), 10);
  v_eligible_pot bigint := 0;
  v_total_comm bigint := 0;
  v_gross_payout bigint := greatest(0, coalesce(p_total_pot, 0));
  v_net_payout bigint := 0;
  v_enriched_participants jsonb := '[]'::jsonb;
  v_distributions jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_pid uuid;
  v_pname text;
  v_pcode text;
  v_aid uuid;
  v_aname text;
  v_acode text;
  v_arole text;
  v_contrib bigint;
  v_is_bot boolean;
  v_admin_map jsonb := '{}'::jsonb;
  v_admin_rec record;
  v_sum_floor bigint := 0;
  v_leftover bigint := 0;
  v_share bigint;
  v_new_bal bigint;
begin
  -- 1. Idempotency: Never settle or credit a game twice
  select * into v_existing from public.game_commission_transactions where game_id = p_game_id;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'tx_ref', v_existing.tx_ref, 'total_commission', v_existing.total_commission);
  end if;

  v_tx_ref := 'GC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  -- 2. Cancelled / Refunded / Zero-pot games generate zero commission
  if p_status in ('cancelled', 'refunded') or coalesce(p_total_pot, 0) <= 0 then
    insert into public.game_commission_transactions (
      tx_ref, game_id, game_type, table_id, table_code, total_pot, commission_rate,
      total_commission, winner_id, winner_name, gross_payout, net_payout, status,
      participants, admin_distributions
    ) values (
      v_tx_ref, p_game_id, p_game_type, p_table_id, p_table_code, greatest(0, coalesce(p_total_pot, 0)), v_rate,
      0, p_winner_id, p_winner_name, 0, 0, p_status,
      coalesce(p_participants, '[]'::jsonb), '[]'::jsonb
    );
    return jsonb_build_object('ok', true, 'duplicate', false, 'tx_ref', v_tx_ref, 'total_commission', 0);
  end if;

  -- 3. Resolve each participating real player's eligible contribution & upline Admin/Agent
  for v_elem in select * from jsonb_array_elements(coalesce(p_participants, '[]'::jsonb))
  loop
    v_is_bot := coalesce((v_elem ->> 'isBot')::boolean, false);
    v_contrib := greatest(0, coalesce((v_elem ->> 'contribution')::bigint, 0));
    if v_is_bot or v_contrib <= 0 then
      continue;
    end if;

    v_pid := nullif(v_elem ->> 'playerId', '')::uuid;
    select p.name, p.code, coalesce(nullif(v_elem ->> 'adminId', '')::uuid, p.parent_id)
      into v_pname, v_pcode, v_aid
      from public.profiles p where p.id = v_pid;

    if v_aid is null then
      select id into v_aid from public.profiles where role = 'superadmin' limit 1;
    end if;

    select name, code, role::text into v_aname, v_acode, v_arole from public.profiles where id = v_aid;

    v_eligible_pot := v_eligible_pot + v_contrib;
    v_enriched_participants := v_enriched_participants || jsonb_build_object(
      'playerId', v_pid,
      'playerName', coalesce(v_pname, v_elem ->> 'playerName', 'Player'),
      'playerCode', coalesce(v_pcode, v_elem ->> 'playerCode', ''),
      'adminId', v_aid,
      'adminName', coalesce(v_aname, 'Platform'),
      'adminCode', coalesce(v_acode, ''),
      'adminRole', coalesce(v_arole, 'admin'),
      'contribution', v_contrib
    );

    if v_aid is not null then
      v_admin_map := jsonb_set(
        v_admin_map,
        array[v_aid::text],
        to_jsonb(coalesce((v_admin_map ->> v_aid::text)::bigint, 0) + v_contrib)
      );
    end if;
  end loop;

  if v_eligible_pot <= 0 then
    insert into public.game_commission_transactions (
      tx_ref, game_id, game_type, table_id, table_code, total_pot, commission_rate,
      total_commission, winner_id, winner_name, gross_payout, net_payout, status,
      participants, admin_distributions
    ) values (
      v_tx_ref, p_game_id, p_game_type, p_table_id, p_table_code, v_gross_payout, v_rate,
      0, p_winner_id, p_winner_name, v_gross_payout, v_gross_payout, 'settled',
      v_enriched_participants, '[]'::jsonb
    );
    return jsonb_build_object('ok', true, 'duplicate', false, 'tx_ref', v_tx_ref, 'total_commission', 0);
  end if;

  -- 4. Calculate total commission from eligible pot
  v_total_comm := floor((v_eligible_pot * v_rate) / 100.0);
  v_net_payout := greatest(0, v_gross_payout - v_total_comm);

  -- 5. Proportionate distribution using Largest Remainder (Hamilton) method
  create temp table if not exists _tmp_comm_dist (
    admin_id uuid,
    contrib bigint,
    floor_share bigint,
    rem numeric,
    final_share bigint
  ) on commit drop;
  truncate table _tmp_comm_dist;

  insert into _tmp_comm_dist (admin_id, contrib, floor_share, rem, final_share)
  select
    k::uuid,
    v::text::bigint,
    floor((v_total_comm::numeric * v::text::bigint) / v_eligible_pot::numeric)::bigint,
    ((v_total_comm::numeric * v::text::bigint) / v_eligible_pot::numeric) - floor((v_total_comm::numeric * v::text::bigint) / v_eligible_pot::numeric),
    floor((v_total_comm::numeric * v::text::bigint) / v_eligible_pot::numeric)::bigint
  from jsonb_each(v_admin_map) as t(k, v);

  select coalesce(sum(floor_share), 0) into v_sum_floor from _tmp_comm_dist;
  v_leftover := greatest(0, v_total_comm - v_sum_floor);

  if v_leftover > 0 then
    update _tmp_comm_dist d
    set final_share = d.final_share + 1
    where d.admin_id in (
      select admin_id from _tmp_comm_dist order by rem desc, contrib desc, admin_id asc limit v_leftover
    );
  end if;

  -- 6. Credit each participating Admin/Agent commission wallet & write immutable ledger
  for v_admin_rec in
    select d.admin_id, d.contrib, d.final_share, p.name, p.code, p.role::text as role
    from _tmp_comm_dist d
    join public.profiles p on p.id = d.admin_id
    order by d.contrib desc
  loop
    v_share := v_admin_rec.final_share;
    v_distributions := v_distributions || jsonb_build_object(
      'adminId', v_admin_rec.admin_id,
      'adminName', v_admin_rec.name,
      'adminCode', v_admin_rec.code,
      'role', v_admin_rec.role,
      'contribution', v_admin_rec.contrib,
      'sharePct', round((v_admin_rec.contrib::numeric / v_eligible_pot::numeric) * 100.0, 2),
      'commissionAmount', v_share
    );

    if v_share > 0 then
      insert into public.admin_commission_wallets (
        admin_id, teen_patti_earned, rummy13_earned, rummy21_earned, total_earned, payable_balance, updated_at
      ) values (
        v_admin_rec.admin_id,
        case when p_game_type = 'teen-patti' then v_share else 0 end,
        case when p_game_type = 'rummy13' then v_share else 0 end,
        case when p_game_type = 'rummy21' then v_share else 0 end,
        v_share,
        v_share,
        now()
      )
      on conflict (admin_id) do update set
        teen_patti_earned = admin_commission_wallets.teen_patti_earned + case when p_game_type = 'teen-patti' then v_share else 0 end,
        rummy13_earned = admin_commission_wallets.rummy13_earned + case when p_game_type = 'rummy13' then v_share else 0 end,
        rummy21_earned = admin_commission_wallets.rummy21_earned + case when p_game_type = 'rummy21' then v_share else 0 end,
        total_earned = admin_commission_wallets.total_earned + v_share,
        payable_balance = admin_commission_wallets.payable_balance + v_share,
        updated_at = now()
      returning payable_balance into v_new_bal;

      insert into public.commission_ledger (
        tx_ref, admin_id, game_id, game_type, entry_type, amount, balance_after, note
      ) values (
        v_tx_ref || '-' || substr(v_admin_rec.admin_id::text, 1, 6),
        v_admin_rec.admin_id,
        p_game_id,
        p_game_type,
        'game_commission',
        v_share,
        v_new_bal,
        'Proportionate ' || p_game_type || ' commission (' || round((v_admin_rec.contrib::numeric / v_eligible_pot::numeric) * 100.0, 2) || '% share of ' || v_total_comm || ')'
      );
    end if;
  end loop;

  -- 7. Record immutable game commission transaction
  insert into public.game_commission_transactions (
    tx_ref, game_id, game_type, table_id, table_code, total_pot, commission_rate,
    total_commission, winner_id, winner_name, gross_payout, net_payout, status,
    participants, admin_distributions
  ) values (
    v_tx_ref, p_game_id, p_game_type, p_table_id, p_table_code, v_eligible_pot, v_rate,
    v_total_comm, p_winner_id, p_winner_name, v_gross_payout, v_net_payout, 'settled',
    v_enriched_participants, v_distributions
  );

  return jsonb_build_object('ok', true, 'duplicate', false, 'tx_ref', v_tx_ref, 'total_commission', v_total_comm, 'distributions', v_distributions);
end;
$$;

-- ============================================================================
-- Reverse Game Commission (for voided/refunded games)
-- ============================================================================
create or replace function public.reverse_game_commission(p_game_id text, p_reason text default 'Game refunded') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tx record;
  v_dist jsonb;
  v_aid uuid;
  v_amt bigint;
  v_new_bal bigint;
begin
  select * into v_tx from public.game_commission_transactions where game_id = p_game_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Game transaction not found');
  end if;
  if v_tx.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;

  for v_dist in select * from jsonb_array_elements(v_tx.admin_distributions)
  loop
    v_aid := (v_dist ->> 'adminId')::uuid;
    v_amt := coalesce((v_dist ->> 'commissionAmount')::bigint, 0);
    if v_amt > 0 then
      update public.admin_commission_wallets
      set
        teen_patti_earned = greatest(0, teen_patti_earned - case when v_tx.game_type = 'teen-patti' then v_amt else 0 end),
        rummy13_earned = greatest(0, rummy13_earned - case when v_tx.game_type = 'rummy13' then v_amt else 0 end),
        rummy21_earned = greatest(0, rummy21_earned - case when v_tx.game_type = 'rummy21' then v_amt else 0 end),
        total_earned = greatest(0, total_earned - v_amt),
        payable_balance = greatest(0, payable_balance - v_amt),
        updated_at = now()
      where admin_id = v_aid
      returning payable_balance into v_new_bal;

      insert into public.commission_ledger (
        tx_ref, admin_id, game_id, game_type, entry_type, amount, balance_after, note
      ) values (
        'REV-' || v_tx.tx_ref || '-' || substr(v_aid::text, 1, 6),
        v_aid, v_tx.game_id, v_tx.game_type, 'reversal', -v_amt, coalesce(v_new_bal, 0), p_reason
      ) on conflict (tx_ref) do nothing;
    end if;
  end loop;

  update public.game_commission_transactions set status = 'refunded' where game_id = p_game_id;
  return jsonb_build_object('ok', true, 'reversed', v_tx.total_commission);
end;
$$;

-- ============================================================================
-- Private Table Fee Collection & Refund (Separate Accounting Category)
-- ============================================================================
create or replace function public.collect_private_table_fee(
  p_table_id text,
  p_table_code text,
  p_game_type text,
  p_creator_id uuid,
  p_base_stake bigint default 0
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg record;
  v_fee bigint := 0;
  v_tx_ref text;
  v_creator record;
  v_new_wallet bigint;
begin
  if p_creator_id is null or p_table_id is null then
    return jsonb_build_object('ok', false, 'error', 'Missing table or creator');
  end if;
  if exists (select 1 from public.private_table_fee_ledger where table_id = p_table_id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  select * into v_cfg from public.commission_settings where id = 1;
  if v_cfg.private_table_fee_mode = 'percent' then
    v_fee := floor((greatest(0, coalesce(p_base_stake, 0)) * coalesce(v_cfg.private_table_fee_value, 0)) / 100.0);
  else
    v_fee := floor(coalesce(v_cfg.private_table_fee_value, 50));
  end if;

  select id, name, code into v_creator from public.profiles where id = p_creator_id;
  v_tx_ref := 'PTF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  if v_fee > 0 then
    update public.wallets
    set coins = coins - v_fee, updated_at = now()
    where user_id = p_creator_id and coins >= v_fee
    returning coins into v_new_wallet;

    if not found then
      return jsonb_build_object('ok', false, 'error', 'Insufficient balance for private table fee');
    end if;

    insert into public.ledger (user_id, amount, balance_after, kind, note)
    values (p_creator_id, -v_fee, v_new_wallet, 'bet', 'Private Table Fee (' || p_game_type || ' #' || coalesce(p_table_code, '') || ')');
  end if;

  insert into public.private_table_fee_ledger (
    tx_ref, table_id, table_code, game_type, creator_id, creator_name, creator_code,
    fee_mode, fee_rate_or_amount, fee_amount, status, note
  ) values (
    v_tx_ref, p_table_id, p_table_code, p_game_type, p_creator_id, v_creator.name, v_creator.code,
    v_cfg.private_table_fee_mode, v_cfg.private_table_fee_value, v_fee, 'collected',
    'Private table start fee credited to platform revenue'
  );

  return jsonb_build_object('ok', true, 'tx_ref', v_tx_ref, 'fee_amount', v_fee);
end;
$$;

create or replace function public.refund_private_table_fee(p_table_id text, p_reason text default 'Table cancelled/error') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_new_wallet bigint;
begin
  select * into v_row from public.private_table_fee_ledger where table_id = p_table_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'No private table fee record found');
  end if;
  if v_row.status = 'refunded' then
    return jsonb_build_object('ok', true, 'already_refunded', true);
  end if;

  if v_row.fee_amount > 0 and v_row.creator_id is not null then
    update public.wallets
    set coins = coins + v_row.fee_amount, updated_at = now()
    where user_id = v_row.creator_id
    returning coins into v_new_wallet;

    if found then
      insert into public.ledger (user_id, amount, balance_after, kind, note)
      values (v_row.creator_id, v_row.fee_amount, v_new_wallet, 'refund', 'Private Table Fee Refund (' || coalesce(v_row.table_code, p_table_id) || '): ' || p_reason);
    end if;
  end if;

  update public.private_table_fee_ledger
  set status = 'refunded', note = p_reason
  where table_id = p_table_id;

  return jsonb_build_object('ok', true, 'refunded_amount', v_row.fee_amount);
end;
$$;

-- ============================================================================
-- Atomic Commission Payout (with duplicate prevention & wallet reconciliation)
-- ============================================================================
create or replace function public.pay_admin_commission(
  p_recipient_id uuid,
  p_amount bigint,
  p_credit_wallet boolean,
  p_note text,
  p_paid_by uuid,
  p_paid_by_name text,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_existing record;
  v_wallet record;
  v_rec record;
  v_new_payable bigint;
  v_new_user_coins bigint;
  v_payout_ref text;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payout amount must be positive';
  end if;

  if p_idempotency_key is not null then
    select * into v_existing from public.commission_payouts where idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('ok', true, 'duplicate', true, 'payout_ref', v_existing.payout_ref);
    end if;
  end if;

  select * into v_rec from public.profiles where id = p_recipient_id;
  if not found then
    raise exception 'Recipient account not found';
  end if;

  insert into public.admin_commission_wallets (admin_id) values (p_recipient_id) on conflict (admin_id) do nothing;
  select * into v_wallet from public.admin_commission_wallets where admin_id = p_recipient_id for update;

  if v_wallet.payable_balance < p_amount then
    raise exception 'Payout amount (%) exceeds payable balance (%)', p_amount, v_wallet.payable_balance;
  end if;

  v_new_payable := v_wallet.payable_balance - p_amount;
  v_payout_ref := 'CP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  update public.admin_commission_wallets
  set total_paid = total_paid + p_amount,
      payable_balance = v_new_payable,
      updated_at = now()
  where admin_id = p_recipient_id;

  if p_credit_wallet then
    update public.wallets set coins = coins + p_amount, updated_at = now()
    where user_id = p_recipient_id
    returning coins into v_new_user_coins;

    insert into public.ledger (user_id, amount, balance_after, kind, counterparty, note)
    values (p_recipient_id, p_amount, v_new_user_coins, 'transfer_in', p_paid_by, coalesce(nullif(p_note, ''), 'Commission payout'));
  end if;

  insert into public.commission_payouts (
    payout_ref, idempotency_key, recipient_id, recipient_name, recipient_code, recipient_role,
    amount, previous_payable, remaining_payable, credited_to_wallet, note, status, paid_by, paid_by_name
  ) values (
    v_payout_ref, p_idempotency_key, p_recipient_id, v_rec.name, v_rec.code, v_rec.role::text,
    p_amount, v_wallet.payable_balance, v_new_payable, p_credit_wallet, coalesce(nullif(p_note, ''), 'Commission settlement'),
    'paid', p_paid_by, p_paid_by_name
  );

  insert into public.commission_ledger (
    tx_ref, admin_id, entry_type, amount, balance_after, note
  ) values (
    v_payout_ref, p_recipient_id, 'payout', -p_amount, v_new_payable, coalesce(nullif(p_note, ''), 'Commission payout')
  );

  insert into public.audit_log (actor_id, actor_name, action, before, after)
  values (
    p_paid_by, p_paid_by_name,
    'Commission Payout to ' || v_rec.name || ' (' || v_rec.code || ')',
    'Payable: ' || v_wallet.payable_balance,
    'Paid: ' || p_amount || ' | Remaining: ' || v_new_payable
  );

  return jsonb_build_object('ok', true, 'payout_ref', v_payout_ref, 'remaining_payable', v_new_payable);
end;
$$;

-- ============================================================================
-- Automatic Triggers for Teen Patti (tp2_tables) & Rummy 13/21 (rm_tables)
-- ============================================================================
create or replace function public.tp2_commission_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pot bigint := coalesce((new.hand ->> 'pot')::bigint, 0);
  v_rate numeric := coalesce((new.hand -> 'rules' ->> 'rakePct')::numeric, public.get_game_commission_rate('teen-patti'), 10);
  v_reason text := coalesce(new.hand -> 'settlement' ->> 'reason', '');
  v_winner_id uuid;
  v_winner_name text;
  v_parts jsonb := '[]'::jsonb;
  v_kv record;
  v_seat jsonb;
  v_is_bot boolean;
begin
  -- Private table fee on first hand start
  if new.code is not null and new.hand_no = 1 and coalesce(old.hand_no, 0) = 0 and new.host is not null then
    perform public.collect_private_table_fee(new.id::text, new.code, 'teen-patti', new.host, new.boot);
  end if;

  -- Settlement trigger
  if new.hand is not null and (new.hand -> 'settlement') is not null and (old.hand is null or (old.hand -> 'settlement') is null) then
    if v_reason = 'VOID' then
      perform public.settle_game_commission(
        'tp2:' || new.id::text || ':' || coalesce(new.hand ->> 'handNo', new.hand_no::text),
        'teen-patti', new.id::text, new.code, v_pot, v_rate, null, null, '[]'::jsonb, 'cancelled'
      );
      return new;
    end if;

    v_winner_id := nullif(new.hand -> 'settlement' -> 'winners' -> 0 ->> 'playerId', '')::uuid;
    select name into v_winner_name from public.profiles where id = v_winner_id;

    for v_kv in select * from jsonb_each(coalesce(new.hand -> 'players', '{}'::jsonb))
    loop
      v_is_bot := coalesce((v_kv.value ->> 'bot')::boolean, false);
      v_parts := v_parts || jsonb_build_object(
        'playerId', v_kv.key,
        'contribution', coalesce((v_kv.value ->> 'contributed')::bigint, 0),
        'isBot', v_is_bot
      );
    end loop;

    perform public.settle_game_commission(
      'tp2:' || new.id::text || ':' || coalesce(new.hand ->> 'handNo', new.hand_no::text),
      'teen-patti', new.id::text, new.code, v_pot, v_rate, v_winner_id, v_winner_name, v_parts, 'settled'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists tp2_commission_trigger on public.tp2_tables;
create trigger tp2_commission_trigger
  after update of hand, hand_no on public.tp2_tables
  for each row execute function public.tp2_commission_trigger();

create or replace function public.rm_commission_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_game_type text := case when coalesce(new.cards, 13) = 21 then 'rummy21' else 'rummy13' end;
  v_rate numeric := public.get_game_commission_rate(v_game_type);
  v_pot bigint := 0;
  v_parts jsonb := '[]'::jsonb;
  v_p jsonb;
  v_winner_id uuid;
  v_winner_name text;
begin
  -- Private table fee on first deal start
  if new.code is not null and new.deal_no = 1 and coalesce(old.deal_no, 0) = 0 and new.host is not null then
    perform public.collect_private_table_fee(new.id::text, new.code, v_game_type, new.host, new.stake);
  end if;

  -- Settlement trigger when deal completes
  if new.status = 'dealdone' and old.status is distinct from 'dealdone' then
    v_winner_id := nullif(new.result ->> 'winnerId', '')::uuid;
    select name into v_winner_name from public.profiles where id = v_winner_id;

    for v_p in select * from jsonb_array_elements(coalesce(new.seats, '[]'::jsonb))
    loop
      if coalesce((v_p ->> 'bot')::boolean, false) = false and nullif(v_p ->> 'id', '') is not null then
        v_pot := v_pot + greatest(0, coalesce((v_p ->> 'paid')::bigint, new.stake));
        v_parts := v_parts || jsonb_build_object(
          'playerId', v_p ->> 'id',
          'contribution', greatest(0, coalesce((v_p ->> 'paid')::bigint, new.stake)),
          'isBot', false
        );
      end if;
    end loop;

    perform public.settle_game_commission(
      'rm:' || new.id::text || ':' || new.match_no::text || ':' || new.deal_no::text,
      v_game_type, new.id::text, new.code, v_pot, v_rate, v_winner_id, v_winner_name, v_parts, 'settled'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists rm_commission_trigger on public.rm_tables;
create trigger rm_commission_trigger
  after update of status, deal_no on public.rm_tables
  for each row execute function public.rm_commission_trigger();

revoke all on function public.get_game_commission_rate(text),
  public.settle_game_commission(text, text, text, text, bigint, numeric, uuid, text, jsonb, text),
  public.reverse_game_commission(text, text),
  public.collect_private_table_fee(text, text, text, uuid, bigint),
  public.refund_private_table_fee(text, text),
  public.pay_admin_commission(uuid, bigint, boolean, text, uuid, text, text),
  public.tp2_commission_trigger(),
  public.rm_commission_trigger()
  from public, anon, authenticated;

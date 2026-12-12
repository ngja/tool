-- 숨은 규칙 거래소: 종목 수를 7개 고정에서 "그 게임의 회사 수"로 바꾼다(새 게임은 8종목, 전광판에 4개씩 두 줄).
-- 이미 있는 7종목 게임 기록도 그대로 유효하다. 함수 본문은 0019 와 같고 종목 수 부분만 다르다.

alter table public.stock_prices drop constraint stock_prices_prices_check,
  add constraint stock_prices_prices_check check (cardinality(prices) between 2 and 12);
alter table public.stock_accounts drop constraint stock_accounts_holdings_check,
  add constraint stock_accounts_holdings_check check (cardinality(holdings) between 2 and 12);
alter table public.stock_accounts drop constraint stock_accounts_secret_stock_check,
  add constraint stock_accounts_secret_stock_check check (secret_stock between 0 and 11);
alter table public.stock_trades drop constraint stock_trades_stock_check,
  add constraint stock_trades_stock_check check (stock between 0 and 11);

-- 방의 종목 수(게임 시작 전이면 0)
create or replace function public._stock_count(p_room_id uuid)
returns int
language sql stable security definer set search_path = public, extensions
as $$
  select coalesce((select cardinality(g.companies) from public.stock_games g where g.room_id = p_room_id), 0);
$$;

create or replace function public._stock_hidden_arr(p_room_id uuid, p_round int)
returns boolean[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(public._stock_hidden(p_room_id, s, p_round) order by s) from generate_series(0, public._stock_count(p_room_id) - 1) s;
$$;

-- 종목별 값(가격 int[] 도 그대로 받는다) → jsonb 배열, 라운드 p_round 에 가려진 종목은 null(p_all 이면 모두 공개)
create or replace function public._stock_mask(p_vals bigint[], p_room_id uuid, p_round int, p_all boolean)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select jsonb_agg(
    case when p_all or not public._stock_hidden(p_room_id, s - 1, p_round) then to_jsonb(p_vals[s]) else 'null'::jsonb end
    order by s)
  from generate_series(1, cardinality(p_vals)) s;
$$;

create or replace function public._stock_value(p_cash bigint, p_holdings int[], p_prices int[])
returns bigint
language sql immutable
as $$
  select p_cash + coalesce((select sum(p_holdings[s]::bigint * p_prices[s]) from generate_series(1, cardinality(p_holdings)) s), 0)::bigint;
$$;

create or replace function public._stock_volume(p_room_id uuid, p_round int, p_side text)
returns bigint[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(coalesce((
    select sum(t.qty) from public.stock_trades t
    where t.room_id = p_room_id and t.round = p_round and t.stock = s and t.side = p_side), 0)::bigint order by s)
  from generate_series(0, public._stock_count(p_room_id) - 1) s;
$$;

create or replace function public._stock_hold(p_room_id uuid)
returns bigint[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(coalesce((select sum(a.holdings[s + 1]) from public.stock_accounts a where a.room_id = p_room_id), 0)::bigint order by s)
  from generate_series(0, public._stock_count(p_room_id) - 1) s;
$$;

create or replace function public._stock_board(r public.party_rooms, g public.stock_games)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  v_all boolean := g.status = 'ended';
  v_stage int := public._stock_stage(g);
  v_hidden boolean[];
  v_any boolean;
  v_last int;
  v_hist jsonb;
  v_stats jsonb;
  v_stand jsonb;
  v_parts jsonb;
begin
  v_hidden := case when g.status = 'playing' then public._stock_hidden_arr(r.id, g.round) else array_fill(false, array[coalesce(cardinality(g.companies), 0)]) end;
  v_any := g.status = 'playing' and true = any(v_hidden);

  select coalesce(jsonb_agg(jsonb_build_object('round', sp.round, 'prices', public._stock_mask(sp.prices, r.id, sp.round, v_all)) order by sp.round), '[]'::jsonb)
  into v_hist
  from public.stock_prices sp where sp.room_id = r.id;

  -- 라운드 round 의 매매 현황은 round + 1 에 공개되므로 그 라운드의 가려짐을 따른다
  select coalesce(jsonb_agg(jsonb_build_object(
      'round', st.round,
      'buy', public._stock_mask(st.buy, r.id, st.round + 1, v_all),
      'sell', public._stock_mask(st.sell, r.id, st.round + 1, v_all),
      'hold', public._stock_mask(st.hold, r.id, st.round + 1, v_all)) order by st.round), '[]'::jsonb)
  into v_stats
  from public.stock_round_stats st where st.room_id = r.id;

  if g.status = 'lobby' then
    v_stand := '[]'::jsonb;
  else
    select max(round) into v_last from public.stock_assets where room_id = r.id;
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'rank', x.rk, 'assets', case when v_any then null else x.assets end)
             order by x.rk, x.joined_at), '[]'::jsonb)
    into v_stand
    from (
      select p.id, p.name, p.joined_at, coalesce(sa.assets, 100000) as assets,
             rank() over (order by coalesce(sa.assets, 100000) desc) as rk
      from public.party_participants p
      join public.stock_accounts a on a.participant_id = p.id
      left join public.stock_assets sa on sa.room_id = r.id and sa.round = v_last and sa.participant_id = p.id
      where p.room_id = r.id and not p.kicked
    ) x;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.joined_at), '[]'::jsonb)
  into v_parts
  from public.party_participants p where p.room_id = r.id and not p.kicked;

  return jsonb_build_object(
    'status', g.status,
    'rounds', g.rounds,
    'round_secs', g.round_secs,
    'round', g.round,
    'remaining_ms', case when g.status = 'playing' then public._remaining_ms(g.deadline) end,
    'closed', g.status = 'playing' and g.deadline <= now(),
    'reveal_rounds', to_jsonb(coalesce(g.reveal_rounds, public._stock_reveal_rounds(g.rounds))),
    'stage', v_stage,
    'companies', to_jsonb(g.companies),
    'rule_texts', case when g.rule_texts is not null then g.rule_texts -> v_stage end,
    'history', v_hist,
    'stats', v_stats,
    'hidden', to_jsonb(v_hidden),
    'standings', v_stand,
    'participants', v_parts,
    'final', v_all);
end;
$$;

create or replace function public.stock_start(p_code text, p_companies text[], p_rules jsonb, p_rule_texts jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games;
begin
  perform public._party_require_host(r.id);
  select * into g from public.stock_games where room_id = r.id for update;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  if g.status <> 'lobby' then
    raise exception using message = 'game_started';
  end if;
  if p_companies is null or cardinality(p_companies) not between 2 and 12
     or (select count(distinct c) from unnest(p_companies) c) <> cardinality(p_companies)
     or exists (select 1 from unnest(p_companies) c where c is null or char_length(btrim(c)) < 1 or char_length(c) > 12)
     or p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) <> cardinality(p_companies)
     or p_rule_texts is null or jsonb_typeof(p_rule_texts) <> 'array' or jsonb_array_length(p_rule_texts) <> 5
     or exists (select 1 from jsonb_array_elements(p_rule_texts) st where jsonb_typeof(st) <> 'array' or jsonb_array_length(st) <> cardinality(p_companies)) then
    raise exception using message = 'invalid_puzzle';
  end if;
  if not exists (select 1 from public.party_participants p where p.room_id = r.id and not p.kicked) then
    raise exception using message = 'invalid_participants';
  end if;

  update public.stock_games set
    status = 'playing',
    reveal_rounds = public._stock_reveal_rounds(g.rounds),
    companies = p_companies,
    rules = p_rules,
    rule_texts = p_rule_texts,
    round = 1,
    deadline = now() + make_interval(secs => g.round_secs),
    started_at = now()
  where room_id = r.id;
  insert into public.stock_prices (room_id, round, prices) values (r.id, 1, array_fill(10000, array[cardinality(p_companies)]));
  insert into public.stock_accounts (participant_id, room_id, cash, holdings)
  select p.id, r.id, 100000, array_fill(0, array[cardinality(p_companies)]) from public.party_participants p where p.room_id = r.id and not p.kicked;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'stock_started');
end;
$$;

create or replace function public.stock_settle_round(p_code text, p_round int, p_prices int[])
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games;
begin
  perform public._party_require_host(r.id);
  select * into g from public.stock_games where room_id = r.id for update;
  if not found or g.status <> 'playing' or g.round <> p_round then
    return;
  end if;
  if g.deadline > now() then
    raise exception using message = 'too_early';
  end if;
  if p_prices is null or cardinality(p_prices) <> cardinality(g.companies)
     or exists (select 1 from unnest(p_prices) x where x is null or x < 100 or x > 1000000000) then
    raise exception using message = 'invalid_puzzle';
  end if;

  insert into public.stock_round_stats (room_id, round, buy, sell, hold)
  values (r.id, p_round, public._stock_volume(r.id, p_round, 'buy'), public._stock_volume(r.id, p_round, 'sell'), public._stock_hold(r.id));
  insert into public.stock_prices (room_id, round, prices) values (r.id, p_round + 1, p_prices);
  insert into public.stock_assets (room_id, round, participant_id, assets)
  select r.id, p_round, a.participant_id, public._stock_value(a.cash, a.holdings, p_prices)
  from public.stock_accounts a where a.room_id = r.id;

  if p_round >= g.rounds then
    update public.stock_games set status = 'ended', ended_at = now() where room_id = r.id;
  else
    update public.stock_games set round = p_round + 1, deadline = now() + make_interval(secs => g.round_secs) where room_id = r.id;
  end if;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'stock_round');
end;
$$;

create or replace function public.stock_trade(p_code text, p_stock int, p_qty int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.stock_games;
  a public.stock_accounts;
  v_now timestamptz;
  v_wait int := 0;
  v_price int;
  v_amount bigint;
begin
  -- 마감(stock_close_round 의 for update)과 직렬화. 잠금을 기다렸을 수 있으므로 시계는 잠근 뒤에 본다
  select * into g from public.stock_games where room_id = r.id for share;
  v_now := clock_timestamp();
  if g.room_id is null or g.status <> 'playing' or g.deadline <= v_now then
    return jsonb_build_object('ok', false, 'reason', 'closed', 'cooldown_ms', 0);
  end if;
  if p_stock is null or p_stock < 0 or p_stock >= cardinality(g.companies) or p_qty is null or p_qty = 0 or abs(p_qty) > 1000000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'cooldown_ms', 0);
  end if;
  select * into a from public.stock_accounts where participant_id = p.id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'cooldown_ms', 0);
  end if;
  if a.last_trade_at is not null and v_now - a.last_trade_at < interval '2 seconds' then
    v_wait := ceil(2000 - extract(epoch from (v_now - a.last_trade_at)) * 1000)::int;
    return jsonb_build_object('ok', false, 'reason', 'too_soon', 'cooldown_ms', greatest(v_wait, 1));
  end if;

  select prices[p_stock + 1] into v_price from public.stock_prices where room_id = r.id and round = g.round;
  v_amount := abs(p_qty)::bigint * v_price;
  if p_qty > 0 then
    if a.cash < v_amount then
      return jsonb_build_object('ok', false, 'reason', 'no_cash', 'cooldown_ms', 0);
    end if;
    update public.stock_accounts
    set cash = cash - v_amount, holdings[p_stock + 1] = holdings[p_stock + 1] + p_qty, last_trade_at = v_now
    where participant_id = p.id returning * into a;
  else
    if a.holdings[p_stock + 1] < -p_qty then
      return jsonb_build_object('ok', false, 'reason', 'no_shares', 'cooldown_ms', 0);
    end if;
    update public.stock_accounts
    set cash = cash + v_amount, holdings[p_stock + 1] = holdings[p_stock + 1] + p_qty, last_trade_at = v_now
    where participant_id = p.id returning * into a;
  end if;
  insert into public.stock_trades (room_id, round, participant_id, stock, side, qty, price)
  values (r.id, g.round, p.id, p_stock, case when p_qty > 0 then 'buy' else 'sell' end, abs(p_qty), v_price);
  -- 열린 방 목록용 활동 시각만(1분에 한 번). 버전·알림은 건드리지 않는다
  update public.party_rooms set last_active_at = now() where id = r.id and last_active_at < now() - interval '1 minute';
  return jsonb_build_object('ok', true, 'cash', a.cash, 'holdings', to_jsonb(a.holdings), 'cooldown_ms', 2000);
end;
$$;

create or replace function public.stock_use_secret(p_code text, p_stock int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.stock_games;
  a public.stock_accounts;
begin
  select * into g from public.stock_games where room_id = r.id for share;
  if not found or g.status <> 'playing' or g.deadline <= clock_timestamp() then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if p_stock is null or p_stock < 0 or p_stock >= cardinality(g.companies) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into a from public.stock_accounts where participant_id = p.id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if a.secret_round is not null then
    return jsonb_build_object('ok', false, 'reason', 'used');
  end if;
  if g.round >= g.rounds then
    return jsonb_build_object('ok', false, 'reason', 'last_round');
  end if;
  update public.stock_accounts set secret_round = g.round, secret_stock = p_stock where participant_id = p.id;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public._stock_count(uuid) from public, anon, authenticated;

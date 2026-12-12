-- 숨은 규칙 거래소: 참가자별 종목 매입 금액(cost). 사면 체결 금액을 더하고, 팔면 가진 수량 중 판 비율만큼 줄인다
-- (평균 단가 유지, 증권사 앱의 평균 매입가 방식). 휴대폰이 보유 종목의 수익 금액·수익률을 보여 준다.
-- 함수 본문은 0019/0020 과 같고 매입 금액 부분만 다르다.

alter table public.stock_accounts add column cost bigint[];

-- 이미 있는 계좌는 거래 기록으로 채운다
do $$
declare
  a record;
  t record;
  v_cost bigint[];
  v_hold int[];
begin
  for a in select participant_id, holdings from public.stock_accounts loop
    v_cost := array_fill(0::bigint, array[cardinality(a.holdings)]);
    v_hold := array_fill(0, array[cardinality(a.holdings)]);
    for t in select stock, side, qty, price from public.stock_trades where participant_id = a.participant_id order by id loop
      if t.side = 'buy' then
        v_cost[t.stock + 1] := v_cost[t.stock + 1] + t.qty::bigint * t.price;
        v_hold[t.stock + 1] := v_hold[t.stock + 1] + t.qty;
      else
        if v_hold[t.stock + 1] > 0 then
          v_cost[t.stock + 1] := v_cost[t.stock + 1] - round(v_cost[t.stock + 1]::numeric * t.qty / v_hold[t.stock + 1])::bigint;
        end if;
        v_hold[t.stock + 1] := v_hold[t.stock + 1] - t.qty;
      end if;
    end loop;
    update public.stock_accounts set cost = v_cost where participant_id = a.participant_id;
  end loop;
end;
$$;

alter table public.stock_accounts alter column cost set not null,
  add constraint stock_accounts_cost_check check (cardinality(cost) = cardinality(holdings));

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
  insert into public.stock_accounts (participant_id, room_id, cash, holdings, cost)
  select p.id, r.id, 100000, array_fill(0, array[cardinality(p_companies)]), array_fill(0::bigint, array[cardinality(p_companies)]) from public.party_participants p where p.room_id = r.id and not p.kicked;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'stock_started');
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
    set cash = cash - v_amount, holdings[p_stock + 1] = holdings[p_stock + 1] + p_qty,
        cost[p_stock + 1] = cost[p_stock + 1] + v_amount, last_trade_at = v_now
    where participant_id = p.id returning * into a;
  else
    if a.holdings[p_stock + 1] < -p_qty then
      return jsonb_build_object('ok', false, 'reason', 'no_shares', 'cooldown_ms', 0);
    end if;
    update public.stock_accounts
    set cash = cash + v_amount, holdings[p_stock + 1] = holdings[p_stock + 1] + p_qty,
        -- 판 비율만큼 매입 금액을 줄인다(평균 단가 유지). 오른쪽 값은 바꾸기 전 행이라 holdings 는 판매 전 수량
        cost[p_stock + 1] = cost[p_stock + 1] - round(cost[p_stock + 1]::numeric * (-p_qty) / holdings[p_stock + 1])::bigint,
        last_trade_at = v_now
    where participant_id = p.id returning * into a;
  end if;
  insert into public.stock_trades (room_id, round, participant_id, stock, side, qty, price)
  values (r.id, g.round, p.id, p_stock, case when p_qty > 0 then 'buy' else 'sell' end, abs(p_qty), v_price);
  -- 열린 방 목록용 활동 시각만(1분에 한 번). 버전·알림은 건드리지 않는다
  update public.party_rooms set last_active_at = now() where id = r.id and last_active_at < now() - interval '1 minute';
  return jsonb_build_object('ok', true, 'cash', a.cash, 'holdings', to_jsonb(a.holdings), 'cost', to_jsonb(a.cost), 'cooldown_ms', 2000);
end;
$$;

create or replace function public.stock_get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games := public._stock_game(r.id);
  p public.party_participants;
  a public.stock_accounts;
  v_joined boolean;
  v_board jsonb;
  v_rank int;
  v_any boolean;
  v_wait int := 0;
begin
  select * into p from public.party_participants where room_id = r.id and uid = auth.uid();
  v_joined := found and not p.kicked;
  if not coalesce(v_joined, false) then
    return jsonb_build_object('joined', false, 'kicked', coalesce(p.kicked, false), 'participant', null, 'board', null, 'me', null);
  end if;
  v_board := public._stock_board(r, g);
  select * into a from public.stock_accounts where participant_id = p.id;
  if a.participant_id is not null then
    select (e->>'rank')::int into v_rank from jsonb_array_elements(v_board->'standings') e where e->>'id' = p.id::text;
    v_any := g.status = 'playing' and true = any(public._stock_hidden_arr(r.id, g.round));
    if a.last_trade_at is not null then
      v_wait := greatest(0, ceil(2000 - extract(epoch from (clock_timestamp() - a.last_trade_at)) * 1000))::int;
    end if;
  end if;
  return jsonb_build_object(
    'joined', true,
    'kicked', false,
    'participant', jsonb_build_object('id', p.id, 'name', p.name),
    'board', v_board,
    'me', case when a.participant_id is not null then jsonb_build_object(
      'cash', a.cash,
      'holdings', to_jsonb(a.holdings),
      'cost', to_jsonb(a.cost),
      'assets', case when v_any then null else public._stock_value(a.cash, a.holdings, public._stock_current_prices(r.id)) end,
      'rank', v_rank,
      'secret', case when a.secret_round is not null then jsonb_build_object('round', a.secret_round, 'stock', a.secret_stock) end,
      'cooldown_ms', v_wait) end);
end;
$$;

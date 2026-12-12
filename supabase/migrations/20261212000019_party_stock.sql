-- 숨은 규칙 거래소(게임 stock).
-- 방 생명주기(만들기·참여·진행자·전광판·목록·닫기·내보내기)는 party_* 를 그대로 쓰고, 이 게임의 상태는 stock_* 테이블에 둔다.
-- 규칙 생성과 주가 계산은 진행자 브라우저(lib/game/hidden-market.ts)가 하고, 서버는 저장·거래 검사·가리기·순위를 맡는다.
-- 가려짐: 라운드 t 에 종목 j 가 가려짐 = 그 종목에 t-1 또는 t-2 라운드에 쓴 시크릿이 있음. 가려진 기록은 게임이 끝날 때까지 가린다.
-- 거래 때는 state_version·Broadcast 를 건드리지 않는다(공개 정보는 라운드가 바뀔 때만 변한다).

alter table public.party_rooms drop constraint party_rooms_game_check;
alter table public.party_rooms add constraint party_rooms_game_check check (game in ('cube', 'rect', 'flag', 'poker', 'stock'));

create table public.stock_games (
  room_id uuid primary key references public.party_rooms (id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  rounds int not null default 12 check (rounds in (8, 12, 16)),
  round_secs int not null default 120 check (round_secs in (60, 90, 120, 180)),
  reveal_rounds int[],
  companies text[],
  rules jsonb,
  rule_texts jsonb,
  round int not null default 0,
  deadline timestamptz,
  started_at timestamptz,
  ended_at timestamptz
);

-- 라운드 round 동안의 가격. 게임이 끝나면 rounds + 1 = 최종가
create table public.stock_prices (
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  round int not null,
  prices int[] not null check (cardinality(prices) = 7),
  primary key (room_id, round)
);

create table public.stock_accounts (
  participant_id uuid primary key references public.party_participants (id) on delete cascade,
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  cash bigint not null,
  holdings int[] not null check (cardinality(holdings) = 7),
  last_trade_at timestamptz,
  secret_round int,
  secret_stock int check (secret_stock between 0 and 6)
);
create index stock_accounts_room_idx on public.stock_accounts (room_id);

create table public.stock_trades (
  id bigserial primary key,
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  round int not null,
  participant_id uuid not null references public.party_participants (id) on delete cascade,
  stock smallint not null check (stock between 0 and 6),
  side text not null check (side in ('buy', 'sell')),
  qty int not null check (qty > 0),
  price int not null,
  created_at timestamptz not null default now()
);
create index stock_trades_room_round_idx on public.stock_trades (room_id, round);

-- 정산 때 라운드 round 의 매수·매도량과 라운드 끝 보유 총량(내보낸 참가자 포함)
create table public.stock_round_stats (
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  round int not null,
  buy bigint[] not null,
  sell bigint[] not null,
  hold bigint[] not null,
  primary key (room_id, round)
);

-- 정산 때 새 가격(round + 1)으로 잰 자산: 라운드 round + 1 의 공개 순위
create table public.stock_assets (
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  round int not null,
  participant_id uuid not null references public.party_participants (id) on delete cascade,
  assets bigint not null,
  primary key (room_id, round, participant_id)
);

alter table public.stock_games enable row level security;
alter table public.stock_prices enable row level security;
alter table public.stock_accounts enable row level security;
alter table public.stock_trades enable row level security;
alter table public.stock_round_stats enable row level security;
alter table public.stock_assets enable row level security;
revoke all on public.stock_games, public.stock_prices, public.stock_accounts, public.stock_trades,
  public.stock_round_stats, public.stock_assets from anon, authenticated;
revoke all on sequence public.stock_trades_id_seq from anon, authenticated;

-- ── 방 만들기·참여·목록 ──────────────────────────────────────

create or replace function public.party_create_room(p_game text)
returns table (code text, host_secret text, display_key text)
language plpgsql security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := public._require_uid();
  v_room_id uuid;
  v_code text;
  v_host_secret text := encode(extensions.gen_random_bytes(24), 'hex');
  v_display_key text := encode(extensions.gen_random_bytes(24), 'hex');
  v_max int;
begin
  if p_game is null or p_game not in ('cube', 'rect', 'flag', 'poker', 'stock') then
    raise exception using message = 'invalid_game';
  end if;
  select (value #>> '{}')::int into v_max from public.app_config where key = 'max_participants_per_room';

  for attempt in 1..10 loop
    v_code := public._new_code();
    begin
      insert into public.party_rooms (code, game, host_uid, max_participants, time_limit)
      values (v_code, p_game, v_uid, coalesce(v_max, 50), case when p_game = 'rect' then 60 else 30 end)
      returning id into v_room_id;
      exit;
    exception when unique_violation then
      if attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  insert into public.party_room_secrets (room_id, host_secret, display_key) values (v_room_id, v_host_secret, v_display_key);
  if p_game = 'stock' then
    insert into public.stock_games (room_id) values (v_room_id);
  end if;
  return query select v_code, v_host_secret, v_display_key;
end;
$$;

-- 게임이 시작된 방에는 새 참가자를 받지 않는다(이미 참가한 사람의 재접속은 insert 가 아니라서 그대로 된다).
-- 게임 행을 for share 로 잡는다: stock_start 와 동시에 들어오면 시작이 끝날 때까지 기다렸다가 바뀐 상태를 본다
-- (그러지 않으면 계좌 없이 참가자만 생길 수 있다). 상태를 where 에 넣으면 잠그기 전에 걸러져 기다리지 않으니 따로 비교한다
create or replace function public._stock_block_late_join()
returns trigger
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_status text;
begin
  select g.status into v_status from public.stock_games g where g.room_id = new.room_id for share;
  if v_status is not null and v_status <> 'lobby' then
    raise exception using message = 'game_started';
  end if;
  return new;
end;
$$;

create trigger stock_block_late_join
before insert on public.party_participants
for each row execute function public._stock_block_late_join();

create or replace function public.party_list_rooms(p_game text)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(x.item order by x.mine desc, x.last_active_at desc), '[]'::jsonb)
  from (
    select
      coalesce(r.host_uid = auth.uid(), false) as mine,
      r.last_active_at,
      jsonb_build_object(
        'code', r.code,
        'participant_count', (select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked),
        'max_participants', r.max_participants,
        'round_number', coalesce(rd.number, nullif(sg.round, 0)),
        'playing', (rd.id is not null and rd.revealed_at is null) or coalesce(sg.status = 'playing', false),
        'created_at', r.created_at,
        'last_active_at', r.last_active_at,
        'mine', coalesce(r.host_uid = auth.uid(), false),
        'listed', r.listed) as item
    from public.party_rooms r
    left join lateral (
      select * from public.party_rounds x where x.room_id = r.id order by x.number desc limit 1
    ) rd on true
    left join public.stock_games sg on sg.room_id = r.id
    where r.game = p_game
      and r.closed_at is null
      and r.last_active_at > now() - interval '2 hours'
      and (r.listed or r.host_uid = auth.uid())
    order by coalesce(r.host_uid = auth.uid(), false) desc, r.last_active_at desc
    limit 30
  ) x;
$$;

-- ── 도우미 ───────────────────────────────────────────────────

create or replace function public._stock_reveal_rounds(p_rounds int)
returns int[]
language sql immutable
as $$
  select case p_rounds when 8 then '{2,4,6,7}'::int[] when 12 then '{3,6,9,10}'::int[] when 16 then '{4,8,12,14}'::int[] end;
$$;

create or replace function public._stock_game(p_room_id uuid)
returns public.stock_games
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  g public.stock_games;
begin
  select * into g from public.stock_games where room_id = p_room_id;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  return g;
end;
$$;

create or replace function public._stock_hidden(p_room_id uuid, p_stock int, p_round int)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (
    select 1 from public.stock_accounts a
    where a.room_id = p_room_id and a.secret_stock = p_stock and a.secret_round in (p_round - 1, p_round - 2)
  );
$$;

create or replace function public._stock_hidden_arr(p_room_id uuid, p_round int)
returns boolean[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(public._stock_hidden(p_room_id, s, p_round) order by s) from generate_series(0, 6) s;
$$;

create or replace function public._stock_stage(g public.stock_games)
returns int
language sql stable
as $$
  select case
    when g.status = 'ended' then 4
    when g.round = 0 then 0
    else (select count(*)::int from unnest(g.reveal_rounds) x where x <= g.round)
  end;
$$;

-- 종목별 값(1..7, 가격 int[] 도 그대로 받는다) → jsonb 배열, 라운드 p_round 에 가려진 종목은 null(p_all 이면 모두 공개)
create or replace function public._stock_mask(p_vals bigint[], p_room_id uuid, p_round int, p_all boolean)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select jsonb_agg(
    case when p_all or not public._stock_hidden(p_room_id, s - 1, p_round) then to_jsonb(p_vals[s]) else 'null'::jsonb end
    order by s)
  from generate_series(1, 7) s;
$$;

create or replace function public._stock_value(p_cash bigint, p_holdings int[], p_prices int[])
returns bigint
language sql immutable
as $$
  select p_cash + coalesce((select sum(p_holdings[s]::bigint * p_prices[s]) from generate_series(1, 7) s), 0)::bigint;
$$;

-- 매수·매도량과 보유 총량은 모든 참가자를 합한 값이라 int 를 넘을 수 있다
create or replace function public._stock_volume(p_room_id uuid, p_round int, p_side text)
returns bigint[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(coalesce((
    select sum(t.qty) from public.stock_trades t
    where t.room_id = p_room_id and t.round = p_round and t.stock = s and t.side = p_side), 0)::bigint order by s)
  from generate_series(0, 6) s;
$$;

create or replace function public._stock_hold(p_room_id uuid)
returns bigint[]
language sql stable security definer set search_path = public, extensions
as $$
  select array_agg(coalesce((select sum(a.holdings[s + 1]) from public.stock_accounts a where a.room_id = p_room_id), 0)::bigint order by s)
  from generate_series(0, 6) s;
$$;

-- 가장 최근 가격(진행 중이면 현재 라운드, 끝났으면 최종가)
create or replace function public._stock_current_prices(p_room_id uuid)
returns int[]
language sql stable security definer set search_path = public, extensions
as $$
  select prices from public.stock_prices where room_id = p_room_id order by round desc limit 1;
$$;

-- 참가자·전광판에 보이는 공개 정보(가리기 적용)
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
  v_hidden := case when g.status = 'playing' then public._stock_hidden_arr(r.id, g.round) else array_fill(false, array[7]) end;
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

-- ── 진행자: 설정·시작·마감·정산 ─────────────────────────────

create or replace function public.stock_configure(p_code text, p_rounds int, p_round_secs int)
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
  if p_rounds is null or p_rounds not in (8, 12, 16) or p_round_secs is null or p_round_secs not in (60, 90, 120, 180) then
    raise exception using message = 'invalid_settings';
  end if;
  update public.stock_games set rounds = p_rounds, round_secs = p_round_secs where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'stock_settings');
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
  if p_companies is null or cardinality(p_companies) <> 7
     or (select count(distinct c) from unnest(p_companies) c) <> 7
     or exists (select 1 from unnest(p_companies) c where c is null or char_length(btrim(c)) < 1 or char_length(c) > 12)
     or p_rules is null or jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) <> 7
     or p_rule_texts is null or jsonb_typeof(p_rule_texts) <> 'array' or jsonb_array_length(p_rule_texts) <> 5
     or exists (select 1 from jsonb_array_elements(p_rule_texts) st where jsonb_typeof(st) <> 'array' or jsonb_array_length(st) <> 7) then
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
  insert into public.stock_prices (room_id, round, prices) values (r.id, 1, array_fill(10000, array[7]));
  insert into public.stock_accounts (participant_id, room_id, cash, holdings)
  select p.id, r.id, 100000, array_fill(0, array[7]) from public.party_participants p where p.room_id = r.id and not p.kicked;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'stock_started');
end;
$$;

-- 이번 라운드 거래를 지금 막는다(이미 마감이 지났거나 다른 라운드면 아무것도 안 함)
create or replace function public.stock_close_round(p_code text, p_round int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games;
begin
  perform public._party_require_host(r.id);
  select * into g from public.stock_games where room_id = r.id for update;
  if found and g.status = 'playing' and g.round = p_round and g.deadline > clock_timestamp() then
    update public.stock_games set deadline = clock_timestamp() where room_id = r.id;
    perform public._party_bump(r.id);
    perform public._party_notify(r.id, 'stock_closing');
  end if;
end;
$$;

-- 진행자가 새 주가를 계산하는 데 쓰는 라운드 p_round 의 입력(마감 뒤에만)
create or replace function public.stock_get_settle_input(p_code text, p_round int)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games;
  v_prices int[];
  v_prev int[];
begin
  perform public._party_require_host(r.id);
  g := public._stock_game(r.id);
  if g.status <> 'playing' or g.round <> p_round then
    raise exception using message = 'invalid_settings';
  end if;
  if g.deadline > now() then
    raise exception using message = 'too_early';
  end if;
  select prices into v_prices from public.stock_prices where room_id = r.id and round = p_round;
  select prices into v_prev from public.stock_prices where room_id = r.id and round = p_round - 1;
  return jsonb_build_object(
    'round', p_round,
    'prev', to_jsonb(coalesce(v_prev, v_prices)),
    'prices', to_jsonb(v_prices),
    'buy', to_jsonb(public._stock_volume(r.id, p_round, 'buy')),
    'sell', to_jsonb(public._stock_volume(r.id, p_round, 'sell')),
    'hold', to_jsonb(public._stock_hold(r.id)),
    'hidden_next', to_jsonb(public._stock_hidden_arr(r.id, p_round + 1)));
end;
$$;

-- 라운드 p_round 정산: 새 가격 저장, 다음 라운드 시작(마지막이면 종료). 같은 라운드 두 번째 요청은 무시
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
  if p_prices is null or cardinality(p_prices) <> 7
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

-- ── 참가자: 거래·시크릿 ──────────────────────────────────────

-- p_qty > 0 매수, < 0 매도. 실패는 예외가 아니라 {ok:false, reason} 으로 돌려준다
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
  if p_stock is null or p_stock < 0 or p_stock > 6 or p_qty is null or p_qty = 0 or abs(p_qty) > 1000000 then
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
  if p_stock is null or p_stock < 0 or p_stock > 6 then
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

-- ── 조회 ─────────────────────────────────────────────────────

-- 전광판(진행자·등록된 전광판)과 참가자. 버전이 같으면 {changed:false}
create or replace function public.stock_get_board_view(p_code text, p_known_version int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games := public._stock_game(r.id);
begin
  if not (public._party_can_view(r.id)
          or exists (select 1 from public.party_participants p where p.room_id = r.id and p.uid = auth.uid() and not p.kicked)) then
    raise exception using message = 'not_participant';
  end if;
  if p_known_version is not null and p_known_version = r.state_version then
    return jsonb_build_object('changed', false, 'version', r.state_version);
  end if;
  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object('code', r.code, 'listed', r.listed, 'max_participants', r.max_participants),
    'board', public._stock_board(r, g));
end;
$$;

-- 진행자: 공개 정보 + 규칙 원본·실제 가격·이번 라운드 실시간 매매·계좌. 실시간 값 때문에 버전 단축이 없다
create or replace function public.stock_get_host_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.stock_games;
  v_prices int[];
begin
  perform public._party_require_host(r.id);
  g := public._stock_game(r.id);
  v_prices := public._stock_current_prices(r.id);
  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object('code', r.code, 'listed', r.listed, 'max_participants', r.max_participants),
    'board', public._stock_board(r, g),
    'host', jsonb_build_object(
      'rules', g.rules,
      'rule_texts_all', g.rule_texts,
      'prices', (select coalesce(jsonb_agg(jsonb_build_object('round', sp.round, 'prices', to_jsonb(sp.prices)) order by sp.round), '[]'::jsonb)
                 from public.stock_prices sp where sp.room_id = r.id),
      'live', case when g.status = 'playing' then jsonb_build_object(
                'buy', to_jsonb(public._stock_volume(r.id, g.round, 'buy')),
                'sell', to_jsonb(public._stock_volume(r.id, g.round, 'sell'))) end,
      'accounts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', p.id, 'name', p.name, 'kicked', p.kicked, 'cash', a.cash, 'holdings', to_jsonb(a.holdings),
                     'assets', public._stock_value(a.cash, a.holdings, v_prices),
                     'secret', case when a.secret_round is not null then jsonb_build_object('round', a.secret_round, 'stock', a.secret_stock) end)
                   order by p.joined_at), '[]'::jsonb)
                   from public.stock_accounts a join public.party_participants p on p.id = a.participant_id
                   where a.room_id = r.id)));
end;
$$;

-- 참가자 본인: 공개 정보 + 내 계좌. 시크릿이 걸린 라운드에는 내 총자산도 숨긴다(가격이 드러나므로)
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
      'assets', case when v_any then null else public._stock_value(a.cash, a.holdings, public._stock_current_prices(r.id)) end,
      'rank', v_rank,
      'secret', case when a.secret_round is not null then jsonb_build_object('round', a.secret_round, 'stock', a.secret_stock) end,
      'cooldown_ms', v_wait) end);
end;
$$;

revoke all on function public._stock_block_late_join(), public._stock_reveal_rounds(int), public._stock_game(uuid),
  public._stock_hidden(uuid, int, int), public._stock_hidden_arr(uuid, int), public._stock_stage(public.stock_games),
  public._stock_mask(bigint[], uuid, int, boolean), public._stock_value(bigint, int[], int[]), public._stock_volume(uuid, int, text),
  public._stock_hold(uuid), public._stock_current_prices(uuid), public._stock_board(public.party_rooms, public.stock_games)
  from public, anon, authenticated;
revoke all on function public.stock_configure(text, int, int), public.stock_start(text, text[], jsonb, jsonb),
  public.stock_close_round(text, int), public.stock_get_settle_input(text, int), public.stock_settle_round(text, int, int[]),
  public.stock_trade(text, int, int), public.stock_use_secret(text, int), public.stock_get_board_view(text, int),
  public.stock_get_host_view(text), public.stock_get_my_view(text)
  from public, anon;
grant execute on function public.stock_configure(text, int, int), public.stock_start(text, text[], jsonb, jsonb),
  public.stock_close_round(text, int), public.stock_get_settle_input(text, int), public.stock_settle_round(text, int, int[]),
  public.stock_trade(text, int, int), public.stock_use_secret(text, int), public.stock_get_board_view(text, int),
  public.stock_get_host_view(text), public.stock_get_my_view(text)
  to authenticated;

-- 얼음판 대소동(게임 ice): 테이블, 방 만들기·목록 반영, 설정·시작·라운드 열기·넘기기, 조회.
-- 방 생명주기(만들기·참여·진행자·전광판·목록·닫기·내보내기)는 party_* 를 그대로 쓰고, 이 게임의 상태는 ice_* 테이블에 둔다.
-- 보드 생성·목표 뽑기·최단 해는 진행자 브라우저(lib/game/ice-slide.ts, ice-slide-solver.ts)가 하고,
-- 서버는 보드·해 검사, 미끄러짐 계산(_ice_slide 는 TS slide 와 같은 규칙), 단계·점수, 가리기를 맡는다.
-- 최적해(ice_rounds.solution)는 결과(phase = 'result') 전에는 ice_get_host_view 에만 나간다.
-- 입찰·시연(ice_bid, ice_tick, ice_move, ice_undo, ice_give_up)과 내보내기 트리거는 다음 마이그레이션(…0024)에서 더한다.
-- 칸 번호 y * 16 + x, 방향 0 위·1 오른쪽·2 아래·3 왼쪽, 벽 비트 1 위·2 오른쪽·4 아래·8 왼쪽. Postgres 배열은 1부터라 walls[cell + 1].

alter table public.party_rooms drop constraint party_rooms_game_check;
alter table public.party_rooms add constraint party_rooms_game_check check (game in ('cube', 'rect', 'flag', 'poker', 'stock', 'ice'));

create table public.ice_games (
  room_id uuid primary key references public.party_rooms (id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  target_count int not null default 17 check (target_count in (8, 12, 17)),
  mode text not null default 'carry' check (mode in ('carry', 'random')),
  walls int[] check (walls is null or cardinality(walls) = 256),
  targets jsonb,
  -- 현재 동물 위치(동물 0..3)
  positions int[] check (positions is null or cardinality(positions) = 4),
  round int not null default 0,
  started_at timestamptz,
  ended_at timestamptz
);

create table public.ice_rounds (
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  number int not null,
  -- ice_games.targets 의 인덱스(0..16)
  target int not null,
  start_positions int[] not null check (cardinality(start_positions) = 4),
  -- 최단 해 [[animal, dir], ...]. null = 상한 초과("12번 넘게")
  solution jsonb,
  phase text not null check (phase in ('thinking', 'bidding', 'demo', 'result')),
  -- bidding: 입찰 마감, demo: 시연 마감(준비 3초 포함)
  deadline timestamptz,
  demo_participant uuid references public.party_participants (id) on delete set null,
  -- 시연 준비가 끝나는 시각(이때부터 이동할 수 있다)
  ready_at timestamptz,
  -- 지금 시연자의 이동 [{a, d, from, to}, ...]
  demo_moves jsonb not null default '[]'::jsonb,
  demo_undos int not null default 0,
  -- 이번 라운드에 시연에 실패한 참가자
  failed uuid[] not null default '{}',
  outcome text check (outcome in ('success', 'none')),
  winner uuid,
  final_positions int[],
  opened_at timestamptz not null default now(),
  ended_at timestamptz,
  primary key (room_id, number)
);

create table public.ice_bids (
  room_id uuid not null,
  round int not null,
  participant_id uuid not null references public.party_participants (id) on delete cascade,
  value int not null check (value between 1 and 30),
  -- 지금 값을 부른 시각(같은 값이면 먼저 부른 사람이 앞)
  bid_at timestamptz not null default now(),
  primary key (room_id, round, participant_id),
  foreign key (room_id, round) references public.ice_rounds (room_id, number) on delete cascade
);

alter table public.ice_games enable row level security;
alter table public.ice_rounds enable row level security;
alter table public.ice_bids enable row level security;
revoke all on public.ice_games, public.ice_rounds, public.ice_bids from anon, authenticated;

-- ── 방 만들기·목록 ───────────────────────────────────────────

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
  if p_game is null or p_game not in ('cube', 'rect', 'flag', 'poker', 'stock', 'ice') then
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
  elsif p_game = 'ice' then
    insert into public.ice_games (room_id) values (v_room_id);
  end if;
  return query select v_code, v_host_secret, v_display_key;
end;
$$;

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
        'round_number', coalesce(rd.number, nullif(sg.round, 0), nullif(ig.round, 0)),
        'playing', (rd.id is not null and rd.revealed_at is null) or coalesce(sg.status = 'playing', false)
                   or coalesce(ig.status = 'playing', false),
        'created_at', r.created_at,
        'last_active_at', r.last_active_at,
        'mine', coalesce(r.host_uid = auth.uid(), false),
        'listed', r.listed) as item
    from public.party_rooms r
    left join lateral (
      select * from public.party_rounds x where x.room_id = r.id order by x.number desc limit 1
    ) rd on true
    left join public.stock_games sg on sg.room_id = r.id
    left join public.ice_games ig on ig.room_id = r.id
    where r.game = p_game
      and r.closed_at is null
      and r.last_active_at > now() - interval '2 hours'
      and (r.listed or r.host_uid = auth.uid())
    order by coalesce(r.host_uid = auth.uid(), false) desc, r.last_active_at desc
    limit 30
  ) x;
$$;

-- ── 엔진: 미끄러짐·해 적용·도착 판정 ─────────────────────────

-- TS slide 와 같은 규칙: 벽, 보드 밖, 다른 동물에 막힐 때까지. 제자리면 원래 칸
create or replace function public._ice_slide(p_walls int[], p_positions int[], p_animal int, p_dir int)
returns int
language plpgsql immutable
as $$
declare
  v_cell int := p_positions[p_animal + 1];
  v_bit int := 1 << p_dir;
  v_x int;
  v_y int;
  v_next int;
begin
  loop
    if (p_walls[v_cell + 1] & v_bit) <> 0 then
      return v_cell;
    end if;
    v_x := v_cell % 16 + case p_dir when 1 then 1 when 3 then -1 else 0 end;
    v_y := v_cell / 16 + case p_dir when 0 then -1 when 2 then 1 else 0 end;
    if v_x < 0 or v_x > 15 or v_y < 0 or v_y > 15 then
      return v_cell;
    end if;
    v_next := v_y * 16 + v_x;
    for i in 1..cardinality(p_positions) loop
      if i <> p_animal + 1 and p_positions[i] = v_next then
        return v_cell;
      end if;
    end loop;
    v_cell := v_next;
  end loop;
end;
$$;

-- 이동 [[animal, dir], ...] 을 차례로 적용한 위치(제자리 이동은 위치가 그대로). 입력은 검사된 것이어야 한다
create or replace function public._ice_apply(p_walls int[], p_positions int[], p_moves jsonb)
returns int[]
language plpgsql immutable
as $$
declare
  v_pos int[] := p_positions;
  v_move jsonb;
  v_animal int;
begin
  for v_move in select e from jsonb_array_elements(coalesce(p_moves, '[]'::jsonb)) e loop
    v_animal := (v_move ->> 0)::int;
    v_pos[v_animal + 1] := public._ice_slide(p_walls, v_pos, v_animal, (v_move ->> 1)::int);
  end loop;
  return v_pos;
end;
$$;

-- 목표 {cell, color, shape} 에 도착했는가. 무지개(color null)면 아무 동물이나
create or replace function public._ice_solved(p_target jsonb, p_positions int[])
returns boolean
language sql immutable
as $$
  select case
    when coalesce(jsonb_typeof(p_target -> 'color'), 'null') = 'null' then (p_target ->> 'cell')::int = any(p_positions)
    else p_positions[(p_target ->> 'color')::int + 1] = (p_target ->> 'cell')::int
  end;
$$;

-- ── 검사 도우미 ──────────────────────────────────────────────

-- 벽 256개 0..15, 이웃 대칭, 가장자리 벽, 가운데 네 칸은 15
create or replace function public._ice_valid_walls(p_walls int[])
returns boolean
language sql immutable
as $$
  select coalesce(p_walls is not null
    and array_ndims(p_walls) = 1
    and array_lower(p_walls, 1) = 1
    and cardinality(p_walls) = 256
    and not exists (select 1 from unnest(p_walls) w where w is null or w < 0 or w > 15)
    and not exists (
      select 1 from generate_series(0, 255) c
      where (c % 16 < 15 and ((p_walls[c + 1] & 2) <> 0) <> ((p_walls[c + 2] & 8) <> 0))
         or (c / 16 < 15 and ((p_walls[c + 1] & 4) <> 0) <> ((p_walls[c + 17] & 1) <> 0))
         or (c / 16 = 0 and (p_walls[c + 1] & 1) = 0)
         or (c / 16 = 15 and (p_walls[c + 1] & 4) = 0)
         or (c % 16 = 0 and (p_walls[c + 1] & 8) = 0)
         or (c % 16 = 15 and (p_walls[c + 1] & 2) = 0))
    and p_walls[120] = 15 and p_walls[121] = 15 and p_walls[136] = 15 and p_walls[137] = 15, false);
$$;

-- 목표 17개를 검사해 [{cell, color, shape}, ...] 로 정리해 돌려준다. 잘못됐으면 null
-- 칸 0..255 서로 다르고 가운데 아님, 색 0..3 × 모양 0..3 한 번씩 + 무지개(color·shape null) 하나
create or replace function public._ice_clean_targets(p_targets jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v_ok boolean;
  v_clean jsonb;
begin
  if p_targets is null or jsonb_typeof(p_targets) <> 'array' or jsonb_array_length(p_targets) <> 17
     or exists (select 1 from jsonb_array_elements(p_targets) e where jsonb_typeof(e) <> 'object') then
    return null;
  end if;
  with t as (
    select x.ord,
      case when jsonb_typeof(x.e -> 'cell') = 'number' and (x.e ->> 'cell') ~ '^\d{1,3}$' then (x.e ->> 'cell')::int end as cell,
      case when jsonb_typeof(x.e -> 'color') = 'number' and (x.e ->> 'color') ~ '^[0-3]$' then (x.e ->> 'color')::int end as color,
      case when jsonb_typeof(x.e -> 'shape') = 'number' and (x.e ->> 'shape') ~ '^[0-3]$' then (x.e ->> 'shape')::int end as shape,
      coalesce(jsonb_typeof(x.e -> 'color'), 'null') = 'null' and coalesce(jsonb_typeof(x.e -> 'shape'), 'null') = 'null' as rainbow
    from jsonb_array_elements(p_targets) with ordinality x(e, ord)
  )
  select
    bool_and(cell is not null and cell between 0 and 255 and cell not in (119, 120, 135, 136)
             and (rainbow or (color is not null and shape is not null)))
      and count(distinct cell) = 17
      and count(*) filter (where rainbow) = 1
      and count(distinct color * 4 + shape) filter (where not rainbow) = 16,
    jsonb_agg(jsonb_build_object('cell', cell, 'color', color, 'shape', shape) order by ord)
  into v_ok, v_clean
  from t;
  return case when coalesce(v_ok, false) then v_clean end;
end;
$$;

create or replace function public._ice_game(p_room_id uuid)
returns public.ice_games
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  g public.ice_games;
begin
  select * into g from public.ice_games where room_id = p_room_id;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  return g;
end;
$$;

-- 아무도 성공하지 못한 라운드의 다음 위치: 최적해가 있으면 그 끝 위치, 없으면 라운드 시작 위치
create or replace function public._ice_none_positions(p_walls int[], rd public.ice_rounds)
returns int[]
language sql immutable
as $$
  select case when rd.solution is null then rd.start_positions else public._ice_apply(p_walls, rd.start_positions, rd.solution) end;
$$;

-- 라운드 끝 공통 처리: result 로, 동물 위치 = p_final, 마지막 라운드면 게임 종료.
-- 잠금·_party_bump·_party_notify('ice_result') 는 부르는 쪽이 한다
create or replace function public._ice_finish(p_room_id uuid, p_number int, p_outcome text, p_winner uuid, p_final int[])
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  update public.ice_rounds set
    phase = 'result',
    outcome = p_outcome,
    winner = p_winner,
    final_positions = p_final,
    deadline = null,
    ended_at = now()
  where room_id = p_room_id and number = p_number;
  update public.ice_games set
    positions = p_final,
    status = case when p_number >= target_count then 'ended' else status end,
    ended_at = case when p_number >= target_count then now() else ended_at end
  where room_id = p_room_id;
end;
$$;

-- ── 조회용 보드 ──────────────────────────────────────────────

-- 전광판·휴대폰·진행자 공용 공개 정보. 최적해는 phase = 'result' 일 때만
create or replace function public._ice_board(r public.party_rooms, g public.ice_games)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  rd public.ice_rounds;
  v_now timestamptz := clock_timestamp();
  v_used jsonb;
  v_round jsonb;
  v_bids jsonb;
  v_demo jsonb;
  v_stand jsonb;
  v_count int;
  v_result boolean;
begin
  select coalesce(jsonb_agg(x.target order by x.number), '[]'::jsonb) into v_used
  from public.ice_rounds x where x.room_id = r.id;

  select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round;
  if rd.room_id is not null then
    -- 적은 수 순, 같은 수면 먼저 부른 순. 내보낸 참가자는 뺀다
    select coalesce(jsonb_agg(jsonb_build_object(
             'participant_id', b.participant_id, 'name', p.name, 'value', b.value,
             'failed', b.participant_id = any(rd.failed))
           order by b.value, b.bid_at), '[]'::jsonb)
    into v_bids
    from public.ice_bids b join public.party_participants p on p.id = b.participant_id
    where b.room_id = r.id and b.round = rd.number and not p.kicked;

    if rd.demo_participant is not null then
      select jsonb_build_object(
               'participant_id', rd.demo_participant,
               'name', p.name,
               'bid', (select b.value from public.ice_bids b where b.room_id = r.id and b.round = rd.number and b.participant_id = rd.demo_participant),
               'moves', rd.demo_moves,
               'undos', rd.demo_undos)
      into v_demo
      from public.party_participants p where p.id = rd.demo_participant;
    end if;

    v_result := rd.phase = 'result';
    v_round := jsonb_build_object(
      'number', rd.number,
      'target', rd.target,
      'start_positions', to_jsonb(rd.start_positions),
      'phase', rd.phase,
      'remaining_ms', case when rd.phase in ('bidding', 'demo') and rd.deadline is not null
                        then greatest(0, ceil(extract(epoch from (rd.deadline - v_now)) * 1000))::int end,
      'ready_ms', case when rd.phase = 'demo' and rd.ready_at is not null
                    then greatest(0, ceil(extract(epoch from (rd.ready_at - v_now)) * 1000))::int end,
      'bids', v_bids,
      'demo', v_demo,
      'outcome', rd.outcome,
      'winner_id', rd.winner,
      'final_positions', to_jsonb(rd.final_positions),
      'solution', case when v_result then rd.solution end,
      'solution_len', case when v_result and rd.solution is not null then jsonb_array_length(rd.solution) end,
      'solution_exceeded', v_result and rd.solution is null);
  end if;

  -- 얻은 목표 수 순위(같은 점수 같은 순위). 내보낸 참가자는 뺀다
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'score', x.score, 'rank', x.rk, 'targets', x.targets)
           order by x.rk, x.joined_at), '[]'::jsonb),
         count(*)
  into v_stand, v_count
  from (
    select p.id, p.name, p.joined_at, s.score, s.targets,
           rank() over (order by s.score desc) as rk
    from public.party_participants p
    cross join lateral (
      select count(*)::int as score, coalesce(jsonb_agg(w.target order by w.number), '[]'::jsonb) as targets
      from public.ice_rounds w where w.room_id = r.id and w.outcome = 'success' and w.winner = p.id
    ) s
    where p.room_id = r.id and not p.kicked
  ) x;

  return jsonb_build_object(
    'status', g.status,
    'target_count', g.target_count,
    'mode', g.mode,
    'walls', to_jsonb(g.walls),
    'targets', g.targets,
    'positions', to_jsonb(g.positions),
    'used', v_used,
    'round', v_round,
    'standings', v_stand,
    'participant_count', v_count);
end;
$$;

-- ── 진행자: 설정·시작·라운드 열기·넘기기 ─────────────────────

create or replace function public.ice_configure(p_code text, p_target_count int, p_mode text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
begin
  perform public._party_require_host(r.id);
  select * into g from public.ice_games where room_id = r.id for update;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  if g.status <> 'lobby' then
    raise exception using message = 'game_started';
  end if;
  if p_target_count is null or p_target_count not in (8, 12, 17) or p_mode is null or p_mode not in ('carry', 'random') then
    raise exception using message = 'invalid_settings';
  end if;
  update public.ice_games set target_count = p_target_count, mode = p_mode where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_settings');
end;
$$;

create or replace function public.ice_start(p_code text, p_walls int[], p_targets jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  v_targets jsonb;
begin
  perform public._party_require_host(r.id);
  select * into g from public.ice_games where room_id = r.id for update;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  if g.status <> 'lobby' then
    raise exception using message = 'game_started';
  end if;
  v_targets := public._ice_clean_targets(p_targets);
  if not public._ice_valid_walls(p_walls) or v_targets is null then
    raise exception using message = 'invalid_puzzle';
  end if;
  if not exists (select 1 from public.party_participants p where p.room_id = r.id and not p.kicked) then
    raise exception using message = 'invalid_participants';
  end if;

  update public.ice_games set
    status = 'playing',
    walls = p_walls,
    targets = v_targets,
    started_at = now()
  where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_started');
end;
$$;

-- 라운드 p_number 를 연다(진행자 브라우저가 고른 목표·시작 위치·최단 해). 같은 번호를 다시 열면 무시
create or replace function public.ice_open_round(p_code text, p_number int, p_target int, p_positions int[], p_solution jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  v_prev public.ice_rounds;
  v_target jsonb;
begin
  perform public._party_require_host(r.id);
  select * into g from public.ice_games where room_id = r.id for update;
  if not found then
    raise exception using message = 'invalid_game';
  end if;
  -- 재시도(새로고침·두 번 누름): 이미 연 라운드면 아무것도 안 함
  if p_number is not null and p_number = g.round
     and exists (select 1 from public.ice_rounds x where x.room_id = r.id and x.number = p_number) then
    return;
  end if;
  if g.status <> 'playing' or p_number is null or p_number <> g.round + 1 or g.round >= g.target_count then
    raise exception using message = 'invalid_settings';
  end if;
  if g.round > 0 then
    select * into v_prev from public.ice_rounds x where x.room_id = r.id and x.number = g.round for update;
    if v_prev.phase is distinct from 'result' then
      raise exception using message = 'invalid_settings';
    end if;
  end if;

  -- 목표: 0..16, 아직 안 씀
  if p_target is null or p_target < 0 or p_target > 16
     or exists (select 1 from public.ice_rounds x where x.room_id = r.id and x.target = p_target) then
    raise exception using message = 'invalid_puzzle';
  end if;
  v_target := g.targets -> p_target;
  -- 위치: 서로 다른 4칸, 가운데 아님, 목표가 이미 풀린 상태가 아님
  if p_positions is null or coalesce(array_ndims(p_positions), 0) <> 1 or array_lower(p_positions, 1) <> 1 or cardinality(p_positions) <> 4
     or exists (select 1 from unnest(p_positions) c where c is null or c < 0 or c > 255 or c in (119, 120, 135, 136))
     or (select count(distinct c) from unnest(p_positions) c) <> 4
     or public._ice_solved(v_target, p_positions) then
    raise exception using message = 'invalid_puzzle';
  end if;
  -- 해: null(상한 초과) 또는 30개 이하의 [0..3, 0..3] 쌍이고 실제로 목표에 닿음
  if p_solution is not null then
    if jsonb_typeof(p_solution) <> 'array' or jsonb_array_length(p_solution) > 30
       or exists (
         select 1 from jsonb_array_elements(p_solution) m
         where jsonb_typeof(m) <> 'array' or jsonb_array_length(m) <> 2
            or jsonb_typeof(m -> 0) <> 'number' or (m ->> 0) !~ '^[0-3]$'
            or jsonb_typeof(m -> 1) <> 'number' or (m ->> 1) !~ '^[0-3]$') then
      raise exception using message = 'invalid_puzzle';
    end if;
    if not public._ice_solved(v_target, public._ice_apply(g.walls, p_positions, p_solution)) then
      raise exception using message = 'invalid_puzzle';
    end if;
  end if;

  insert into public.ice_rounds (room_id, number, target, start_positions, solution, phase)
  values (r.id, p_number, p_target, p_positions, p_solution, 'thinking');
  update public.ice_games set positions = p_positions, round = p_number where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_round');
end;
$$;

-- 진행자 넘기기: thinking/bidding → 아무도 못 얻고 result(최적해 끝 위치). 이미 끝났거나 다른 라운드면 무시.
-- demo(지금 시연자 실패 처리)는 다음 마이그레이션에서 이 함수를 create or replace 로 넓힌다
create or replace function public.ice_skip(p_code text, p_number int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  rd public.ice_rounds;
begin
  perform public._party_require_host(r.id);
  select * into g from public.ice_games where room_id = r.id for update;
  if not found or g.status <> 'playing' or p_number is distinct from g.round then
    return;
  end if;
  select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = p_number for update;
  if not found or rd.phase not in ('thinking', 'bidding') then
    return;
  end if;
  perform public._ice_finish(r.id, rd.number, 'none', null, public._ice_none_positions(g.walls, rd));
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_result');
end;
$$;

-- ── 조회 ─────────────────────────────────────────────────────

-- 전광판(진행자·등록된 전광판)과 참가자. 버전이 같으면 {changed:false}
create or replace function public.ice_get_board_view(p_code text, p_known_version int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games := public._ice_game(r.id);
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
    'board', public._ice_board(r, g));
end;
$$;

-- 진행자: 공개 정보 + 지금 라운드의 최적해(단계와 무관)
create or replace function public.ice_get_host_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  rd public.ice_rounds;
begin
  perform public._party_require_host(r.id);
  g := public._ice_game(r.id);
  select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round;
  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object('code', r.code, 'listed', r.listed, 'max_participants', r.max_participants),
    'board', public._ice_board(r, g),
    'host', jsonb_build_object(
      'solution', rd.solution,
      'solution_len', case when rd.solution is not null then jsonb_array_length(rd.solution) end,
      'solution_exceeded', rd.room_id is not null and rd.solution is null));
end;
$$;

-- 참가자 본인
create or replace function public.ice_get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games := public._ice_game(r.id);
  p public.party_participants;
begin
  select * into p from public.party_participants where room_id = r.id and uid = auth.uid();
  if not found or p.kicked then
    return jsonb_build_object('joined', false, 'kicked', coalesce(p.kicked, false), 'participant', null, 'board', null);
  end if;
  return jsonb_build_object(
    'joined', true,
    'kicked', false,
    'participant', jsonb_build_object('id', p.id, 'name', p.name),
    'board', public._ice_board(r, g));
end;
$$;

revoke all on function public._ice_slide(int[], int[], int, int), public._ice_apply(int[], int[], jsonb),
  public._ice_solved(jsonb, int[]), public._ice_valid_walls(int[]), public._ice_clean_targets(jsonb),
  public._ice_game(uuid), public._ice_none_positions(int[], public.ice_rounds),
  public._ice_finish(uuid, int, text, uuid, int[]), public._ice_board(public.party_rooms, public.ice_games)
  from public, anon, authenticated;
revoke all on function public.ice_configure(text, int, text), public.ice_start(text, int[], jsonb),
  public.ice_open_round(text, int, int, int[], jsonb), public.ice_skip(text, int),
  public.ice_get_board_view(text, int), public.ice_get_host_view(text), public.ice_get_my_view(text)
  from public, anon;
grant execute on function public.ice_configure(text, int, text), public.ice_start(text, int[], jsonb),
  public.ice_open_round(text, int, int, int[], jsonb), public.ice_skip(text, int),
  public.ice_get_board_view(text, int), public.ice_get_host_view(text), public.ice_get_my_view(text)
  to authenticated;

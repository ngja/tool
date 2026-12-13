-- 얼음판 대소동(게임 ice): 라운드 특수 타일(눈더미·썰매 경사판·얼음굴)과 최단 해 보너스.
-- 타일은 진행자 브라우저가 라운드마다 만들어 ice_open_round 로 보내고 라운드 행에 저장한다.
-- _ice_slide 는 TS slidePath(lib/game/ice-slide.ts)와 같은 순서·규칙으로 미끄러뜨린다(한 번 이동 1024 단계 안전장치).
-- 고리(끝없이 도는 배치) 검사는 서버에서 하지 않는다: 진행자 생성기가 막고, 서버는 1024 안전장치로 반드시 끝난다.
-- 타일 JSON 정규형: {"snow": [cell], "slopes": [{"cell", "color", "kind"}], "tunnels": [[a, b]]}. 이전 라운드의 '{}' 는 타일 없음.
-- 잠금 순서(게임 → 라운드)와 결과 전 최적해 가리기는 …0023·…0024 그대로다.

alter table public.ice_rounds add column tiles jsonb not null default '{}'::jsonb;
alter table public.ice_rounds add column bonus boolean not null default false;

-- ── 엔진 ─────────────────────────────────────────────────────

-- 저장된 타일을 정규형으로('{}'·null → 빈 타일). 저장 값은 이미 검사된 것이어야 한다
create or replace function public._ice_tiles(p jsonb)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object(
    'snow', coalesce(p -> 'snow', '[]'::jsonb),
    'slopes', coalesce(p -> 'slopes', '[]'::jsonb),
    'tunnels', coalesce(p -> 'tunnels', '[]'::jsonb));
$$;

-- p_animal 말고 다른 동물이 p_cell 에 있는가
create or replace function public._ice_occupied(p_positions int[], p_animal int, p_cell int)
returns boolean
language plpgsql immutable
as $$
begin
  for i in 1..cardinality(p_positions) loop
    if i <> p_animal + 1 and p_positions[i] = p_cell then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- p_cell 에서 p_dir 쪽 이웃 칸. 벽이 있거나 판 밖이면 null
create or replace function public._ice_step(p_walls int[], p_cell int, p_dir int)
returns int
language plpgsql immutable
as $$
declare
  v_x int;
  v_y int;
begin
  if (p_walls[p_cell + 1] & (1 << p_dir)) <> 0 then
    return null;
  end if;
  v_x := p_cell % 16 + case p_dir when 1 then 1 when 3 then -1 else 0 end;
  v_y := p_cell / 16 + case p_dir when 0 then -1 when 2 then 1 else 0 end;
  if v_x < 0 or v_x > 15 or v_y < 0 or v_y > 15 then
    return null;
  end if;
  return v_y * 16 + v_x;
end;
$$;

-- TS slidePath 와 같은 규칙. 한 단계마다:
-- (1) 지금 칸에서 그 방향이 벽·판 밖 → 지금 칸, (2) 다음 칸에 다른 동물 → 지금 칸, (3) 다음 칸이 눈더미 → 다음 칸,
-- (4) 다음 칸이 다른 색 경사판 → 꺾인 방향이 벽이거나 그 다음 칸에 다른 동물이면 지금 칸, 아니면 경사판 칸으로 가서 꺾여 계속,
-- (5) 다음 칸이 굴 → 반대쪽 굴에 다른 동물이면 지금 칸, 아니면 반대쪽 굴로 옮겨 같은 방향으로 계속, (6) 다음 칸으로.
-- 1024 단계(한 칸·꺾임·굴 이동 모두 한 단계)를 넘으면 그 자리에서 멈춘 것으로 본다.
-- 동물·방향이 범위 밖이거나 위치가 비어 있으면 null(…0024 와 같음)
create or replace function public._ice_slide(p_walls int[], p_tiles jsonb, p_positions int[], p_animal int, p_dir int)
returns int
language plpgsql immutable
as $$
declare
  v_tiles jsonb := public._ice_tiles(p_tiles);
  v_snow int[];
  v_slope_cell int[];
  v_slope_color int[];
  v_slope_kind text[];
  v_tun_a int[];
  v_tun_b int[];
  v_cell int;
  v_dir int;
  v_next int;
  v_d2 int;
  v_after int;
  v_exit int;
  v_i int;
begin
  if p_animal is null or p_animal < 0 or p_animal > 3 or p_dir is null or p_dir < 0 or p_dir > 3 then
    return null;
  end if;
  v_cell := p_positions[p_animal + 1];
  if v_cell is null or v_cell < 0 or v_cell > 255 then
    return null;
  end if;

  select coalesce(array_agg((e #>> '{}')::int order by o), '{}') into v_snow
  from jsonb_array_elements(v_tiles -> 'snow') with ordinality x(e, o);
  select coalesce(array_agg((e ->> 'cell')::int order by o), '{}'),
         coalesce(array_agg((e ->> 'color')::int order by o), '{}'),
         coalesce(array_agg(e ->> 'kind' order by o), '{}')
  into v_slope_cell, v_slope_color, v_slope_kind
  from jsonb_array_elements(v_tiles -> 'slopes') with ordinality x(e, o);
  select coalesce(array_agg((e ->> 0)::int order by o), '{}'), coalesce(array_agg((e ->> 1)::int order by o), '{}')
  into v_tun_a, v_tun_b
  from jsonb_array_elements(v_tiles -> 'tunnels') with ordinality x(e, o);

  v_dir := p_dir;
  for v_steps in 1..1024 loop
    -- (1)
    v_next := public._ice_step(p_walls, v_cell, v_dir);
    if v_next is null then
      return v_cell;
    end if;
    -- (2)
    if public._ice_occupied(p_positions, p_animal, v_next) then
      return v_cell;
    end if;
    -- (3)
    if v_next = any(v_snow) then
      return v_next;
    end if;
    -- (4) 같은 색 동물에게는 평범한 칸이므로 굴 검사로 넘어간다
    v_i := array_position(v_slope_cell, v_next);
    if v_i is not null and v_slope_color[v_i] <> p_animal then
      v_d2 := case v_slope_kind[v_i] when '/' then (array[1, 0, 3, 2])[v_dir + 1] else (array[3, 2, 1, 0])[v_dir + 1] end;
      v_after := public._ice_step(p_walls, v_next, v_d2);
      if v_after is null or public._ice_occupied(p_positions, p_animal, v_after) then
        return v_cell;
      end if;
      v_cell := v_next;
      v_dir := v_d2;
      continue;
    end if;
    -- (5) 앞쪽 쌍부터(TS tunnels.find 와 같은 순서)
    v_exit := null;
    for k in 1..cardinality(v_tun_a) loop
      if v_tun_a[k] = v_next then
        v_exit := v_tun_b[k];
        exit;
      elsif v_tun_b[k] = v_next then
        v_exit := v_tun_a[k];
        exit;
      end if;
    end loop;
    if v_exit is not null then
      if public._ice_occupied(p_positions, p_animal, v_exit) then
        return v_cell;
      end if;
      v_cell := v_exit;
      continue;
    end if;
    -- (6)
    v_cell := v_next;
  end loop;
  return v_cell;
end;
$$;

-- 이동 [[animal, dir], ...] 을 차례로 적용한 위치(라운드 타일 반영). 입력은 검사된 것이어야 한다
create or replace function public._ice_apply(p_walls int[], p_tiles jsonb, p_positions int[], p_moves jsonb)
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
    v_pos[v_animal + 1] := public._ice_slide(p_walls, p_tiles, v_pos, v_animal, (v_move ->> 1)::int);
  end loop;
  return v_pos;
end;
$$;

-- 진행자가 보낸 타일을 검사해 정규형으로 돌려준다. 잘못됐으면 null.
-- 형식, 눈더미 ≤ 4, 경사판 ≤ 3(color 0..3, kind "/"·"\"), 굴 ≤ 2쌍(쌍마다 칸 2개),
-- 모든 칸 0..255·서로 다름·서로 상하좌우 이웃 아님·목표 칸 아님·가운데 4칸과 그 둘레 12칸 아님·시작 칸 아님
create or replace function public._ice_clean_tiles(p_tiles jsonb, p_targets jsonb, p_positions int[])
returns jsonb
language plpgsql immutable
as $$
declare
  v_snow jsonb;
  v_slopes jsonb;
  v_tunnels jsonb;
  v_cells int[] := '{}';
  v_out_snow jsonb := '[]'::jsonb;
  v_out_slopes jsonb := '[]'::jsonb;
  v_out_tunnels jsonb := '[]'::jsonb;
  e jsonb;
  v_c int;
  v_a int;
  v_b int;
begin
  if p_tiles is null or jsonb_typeof(p_tiles) <> 'object' then
    return null;
  end if;
  v_snow := coalesce(p_tiles -> 'snow', '[]'::jsonb);
  v_slopes := coalesce(p_tiles -> 'slopes', '[]'::jsonb);
  v_tunnels := coalesce(p_tiles -> 'tunnels', '[]'::jsonb);
  if jsonb_typeof(v_snow) <> 'array' or jsonb_typeof(v_slopes) <> 'array' or jsonb_typeof(v_tunnels) <> 'array'
     or jsonb_array_length(v_snow) > 4 or jsonb_array_length(v_slopes) > 3 or jsonb_array_length(v_tunnels) > 2 then
    return null;
  end if;

  for e in select x from jsonb_array_elements(v_snow) x loop
    if jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^\d{1,3}$' then
      return null;
    end if;
    v_c := (e #>> '{}')::int;
    v_cells := v_cells || v_c;
    v_out_snow := v_out_snow || to_jsonb(v_c);
  end loop;

  for e in select x from jsonb_array_elements(v_slopes) x loop
    if jsonb_typeof(e) <> 'object'
       or coalesce(jsonb_typeof(e -> 'cell'), '') <> 'number' or (e ->> 'cell') !~ '^\d{1,3}$'
       or coalesce(jsonb_typeof(e -> 'color'), '') <> 'number' or (e ->> 'color') !~ '^[0-3]$'
       or coalesce(jsonb_typeof(e -> 'kind'), '') <> 'string' or (e ->> 'kind') not in ('/', '\') then
      return null;
    end if;
    v_c := (e ->> 'cell')::int;
    v_cells := v_cells || v_c;
    v_out_slopes := v_out_slopes || jsonb_build_object('cell', v_c, 'color', (e ->> 'color')::int, 'kind', e ->> 'kind');
  end loop;

  for e in select x from jsonb_array_elements(v_tunnels) x loop
    if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) <> 2
       or jsonb_typeof(e -> 0) <> 'number' or (e ->> 0) !~ '^\d{1,3}$'
       or jsonb_typeof(e -> 1) <> 'number' or (e ->> 1) !~ '^\d{1,3}$' then
      return null;
    end if;
    v_a := (e ->> 0)::int;
    v_b := (e ->> 1)::int;
    v_cells := v_cells || v_a || v_b;
    v_out_tunnels := v_out_tunnels || jsonb_build_array(jsonb_build_array(v_a, v_b));
  end loop;

  if exists (
       select 1 from unnest(v_cells) c
       where c > 255
          or c in (119, 120, 135, 136, 102, 103, 104, 105, 118, 121, 134, 137, 150, 151, 152, 153)
          or c = any(p_positions)
          or exists (select 1 from jsonb_array_elements(p_targets) t where (t ->> 'cell')::int = c))
     or (select count(distinct c) from unnest(v_cells) c) <> cardinality(v_cells)
     or exists (
       select 1 from unnest(v_cells) a, unnest(v_cells) b
       where abs(a % 16 - b % 16) + abs(a / 16 - b / 16) = 1) then
    return null;
  end if;
  return jsonb_build_object('snow', v_out_snow, 'slopes', v_out_slopes, 'tunnels', v_out_tunnels);
end;
$$;

-- 성공 라운드의 보너스: 보너스 라운드이고 최단 해가 있으며 시연 이동 수가 최단 해 길이와 같다
create or replace function public._ice_bonus_awarded(rd public.ice_rounds)
returns boolean
language sql immutable
as $$
  select rd.outcome = 'success' and rd.bonus and rd.solution is not null
         and jsonb_array_length(rd.demo_moves) = jsonb_array_length(rd.solution);
$$;

-- 아무도 성공하지 못한 라운드의 다음 위치: 최적해가 있으면 (라운드 타일을 반영한) 그 끝 위치, 없으면 라운드 시작 위치
create or replace function public._ice_none_positions(p_walls int[], rd public.ice_rounds)
returns int[]
language sql immutable
as $$
  select case when rd.solution is null then rd.start_positions
              else public._ice_apply(p_walls, rd.tiles, rd.start_positions, rd.solution) end;
$$;

-- ── 조회용 보드(…0023 에 타일·보너스를 더함) ────────────────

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
      'solution_exceeded', v_result and rd.solution is null,
      'tiles', public._ice_tiles(rd.tiles),
      'bonus', rd.bonus,
      'bonus_awarded', case when v_result and rd.outcome = 'success' then public._ice_bonus_awarded(rd) end);
  end if;

  -- 점수(얻은 목표 수 + 보너스 수) 순위(같은 점수 같은 순위). 내보낸 참가자는 뺀다
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'score', x.score, 'rank', x.rk,
                                               'targets', x.targets, 'bonuses', x.bonuses)
           order by x.rk, x.joined_at), '[]'::jsonb),
         count(*)
  into v_stand, v_count
  from (
    select p.id, p.name, p.joined_at, s.won + s.bonuses as score, s.bonuses, s.targets,
           rank() over (order by s.won + s.bonuses desc) as rk
    from public.party_participants p
    cross join lateral (
      select count(*)::int as won,
             (count(*) filter (where public._ice_bonus_awarded(w)))::int as bonuses,
             coalesce(jsonb_agg(w.target order by w.number), '[]'::jsonb) as targets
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

-- ── 진행자: 라운드 열기(타일·보너스 추가) ────────────────────

drop function public.ice_open_round(text, int, int, int[], jsonb);

-- 라운드 p_number 를 연다(진행자 브라우저가 고른 목표·시작 위치·최단 해·타일·보너스). 같은 번호를 다시 열면 무시
create or replace function public.ice_open_round(p_code text, p_number int, p_target int, p_positions int[], p_solution jsonb,
                                                 p_tiles jsonb, p_bonus boolean)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  v_prev public.ice_rounds;
  v_target jsonb;
  v_tiles jsonb;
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
  if g.status <> 'playing' or p_number is null or p_number <> g.round + 1 or g.round >= g.target_count or p_bonus is null then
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
  -- 타일: 형식·개수·칸 조건
  v_tiles := public._ice_clean_tiles(p_tiles, g.targets, p_positions);
  if v_tiles is null then
    raise exception using message = 'invalid_puzzle';
  end if;
  -- 해: null(상한 초과) 또는 30개 이하의 [0..3, 0..3] 쌍이고 (타일을 반영해) 실제로 목표에 닿음
  if p_solution is not null then
    if jsonb_typeof(p_solution) <> 'array' or jsonb_array_length(p_solution) > 30
       or exists (
         select 1 from jsonb_array_elements(p_solution) m
         where jsonb_typeof(m) <> 'array' or jsonb_array_length(m) <> 2
            or jsonb_typeof(m -> 0) <> 'number' or (m ->> 0) !~ '^[0-3]$'
            or jsonb_typeof(m -> 1) <> 'number' or (m ->> 1) !~ '^[0-3]$') then
      raise exception using message = 'invalid_puzzle';
    end if;
    if not public._ice_solved(v_target, public._ice_apply(g.walls, v_tiles, p_positions, p_solution)) then
      raise exception using message = 'invalid_puzzle';
    end if;
  end if;

  insert into public.ice_rounds (room_id, number, target, start_positions, solution, phase, tiles, bonus)
  values (r.id, p_number, p_target, p_positions, p_solution, 'thinking', v_tiles, p_bonus);
  update public.ice_games set positions = p_positions, round = p_number where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_round');
end;
$$;

-- ── 참가자: 시연(라운드 타일 반영) ───────────────────────────

-- 시연자 본인, 준비 뒤·마감 전, 이동 수 < 입찰값일 때 한 번 미끄러뜨린다. 도착하면 같은 호출에서 성공
create or replace function public.ice_move(p_code text, p_animal int, p_dir int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.ice_games;
  rd public.ice_rounds;
  v_now timestamptz;
  v_bid int;
  v_from int;
  v_to int;
  v_pos int[];
  v_solved boolean;
begin
  select * into g from public.ice_games where room_id = r.id for update;
  if g.room_id is not null then
    select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round for update;
  end if;
  v_now := clock_timestamp();
  if g.room_id is null or g.status <> 'playing' or rd.room_id is null or rd.phase <> 'demo'
     or rd.demo_participant is distinct from p.id then
    return jsonb_build_object('ok', false, 'reason', 'not_demo');
  end if;
  if v_now < rd.ready_at then
    return jsonb_build_object('ok', false, 'reason', 'not_ready');
  end if;
  if rd.deadline <= v_now then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if p_animal is null or p_animal < 0 or p_animal > 3 or p_dir is null or p_dir < 0 or p_dir > 3 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select b.value into v_bid from public.ice_bids b where b.room_id = r.id and b.round = rd.number and b.participant_id = p.id;
  if v_bid is null or jsonb_array_length(rd.demo_moves) >= v_bid then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;

  v_pos := g.positions;
  v_from := v_pos[p_animal + 1];
  v_to := public._ice_slide(g.walls, rd.tiles, v_pos, p_animal, p_dir);
  if v_to is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if v_to = v_from then
    return jsonb_build_object('ok', false, 'reason', 'no_move');
  end if;
  v_pos[p_animal + 1] := v_to;
  update public.ice_rounds
  set demo_moves = demo_moves || jsonb_build_array(jsonb_build_object('a', p_animal, 'd', p_dir, 'from', v_from, 'to', v_to))
  where room_id = r.id and number = rd.number;
  update public.ice_games set positions = v_pos where room_id = r.id;

  v_solved := public._ice_solved(g.targets -> rd.target, v_pos);
  if v_solved then
    perform public._ice_finish(r.id, rd.number, 'success', p.id, v_pos);
  end if;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, case when v_solved then 'ice_result' else 'ice_move' end);
  return jsonb_build_object('ok', true, 'positions', to_jsonb(v_pos), 'solved', v_solved);
end;
$$;

-- 이전 서명은 호출부를 모두 바꿨으므로 지운다
drop function public._ice_apply(int[], int[], jsonb);
drop function public._ice_slide(int[], int[], int, int);

revoke all on function public._ice_tiles(jsonb), public._ice_occupied(int[], int, int), public._ice_step(int[], int, int),
  public._ice_slide(int[], jsonb, int[], int, int), public._ice_apply(int[], jsonb, int[], jsonb),
  public._ice_clean_tiles(jsonb, jsonb, int[]), public._ice_bonus_awarded(public.ice_rounds)
  from public, anon, authenticated;
revoke all on function public.ice_open_round(text, int, int, int[], jsonb, jsonb, boolean) from public, anon;
grant execute on function public.ice_open_round(text, int, int, int[], jsonb, jsonb, boolean) to authenticated;

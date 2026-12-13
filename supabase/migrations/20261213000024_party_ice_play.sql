-- 얼음판 대소동(게임 ice): 입찰, 마감 처리(tick), 시연(이동·되돌리기·포기), 실패 처리, 내보내기 트리거.
-- 잠금 순서는 …0023 과 같다: 게임 행(ice_games) → 라운드 행(ice_rounds).
-- 마감 비교와 마감·준비 시각 설정은 모두 clock_timestamp()(잠금을 기다린 뒤의 실제 시각)로 한다.
-- 결과(phase = 'result') 전에는 최적해를 어떤 응답에도 넣지 않는다(뷰는 …0023 의 _ice_board 그대로).

-- ── 엔진 보강 ────────────────────────────────────────────────

-- …0023 과 같은 규칙. 동물·방향이 범위 밖이거나 위치가 비어 있으면(끝없이 돌던 경우) null
create or replace function public._ice_slide(p_walls int[], p_positions int[], p_animal int, p_dir int)
returns int
language plpgsql immutable
as $$
declare
  v_cell int;
  v_bit int;
  v_x int;
  v_y int;
  v_next int;
begin
  if p_animal is null or p_animal < 0 or p_animal > 3 or p_dir is null or p_dir < 0 or p_dir > 3 then
    return null;
  end if;
  v_cell := p_positions[p_animal + 1];
  if v_cell is null or v_cell < 0 or v_cell > 255 then
    return null;
  end if;
  v_bit := 1 << p_dir;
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

-- ── 시연 순서 ────────────────────────────────────────────────

-- 다음 시연자를 세운다: 실패하지 않았고 내보내지지 않은 입찰자 중 적은 수, 같으면 먼저 부른 순.
-- 있으면 demo(준비 3초 + 60초), 동물은 라운드 시작 위치로. 없으면 아무도 못 얻고 result(최적해 끝 위치).
-- 게임·라운드 행을 잠그고 bump·알림까지 한다(부르는 쪽이 이미 잠갔어도 같은 트랜잭션이라 그대로 지나간다)
create or replace function public._ice_start_demo(p_room_id uuid, p_number int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  g public.ice_games;
  rd public.ice_rounds;
  v_next uuid;
  v_ready timestamptz;
begin
  select * into g from public.ice_games where room_id = p_room_id for update;
  select * into rd from public.ice_rounds where room_id = p_room_id and number = p_number for update;
  if rd.room_id is null or rd.phase not in ('bidding', 'demo') then
    return;
  end if;

  select b.participant_id into v_next
  from public.ice_bids b join public.party_participants p on p.id = b.participant_id
  where b.room_id = p_room_id and b.round = p_number and not p.kicked and not (b.participant_id = any(rd.failed))
  order by b.value, b.bid_at
  limit 1;

  if v_next is not null then
    v_ready := clock_timestamp() + interval '3 seconds';
    update public.ice_rounds set
      phase = 'demo',
      demo_participant = v_next,
      ready_at = v_ready,
      deadline = v_ready + interval '60 seconds',
      demo_moves = '[]'::jsonb,
      demo_undos = 0
    where room_id = p_room_id and number = p_number;
    update public.ice_games set positions = rd.start_positions where room_id = p_room_id;
    perform public._party_bump(p_room_id);
    perform public._party_notify(p_room_id, 'ice_demo');
  else
    -- 뷰는 demo_participant 가 있으면 시연을 보여 주므로 비운다
    update public.ice_rounds set demo_participant = null, ready_at = null, demo_moves = '[]'::jsonb, demo_undos = 0
    where room_id = p_room_id and number = p_number;
    perform public._ice_finish(p_room_id, p_number, 'none', null, public._ice_none_positions(g.walls, rd));
    perform public._party_bump(p_room_id);
    perform public._party_notify(p_room_id, 'ice_result');
  end if;
end;
$$;

-- 실패 처리 하나로(시연 시간 끝, 포기, 진행자 건너뛰기, 내보내기): 지금 시연자를 failed 에 넣고 다음 시연자
create or replace function public._ice_fail(p_room_id uuid, p_number int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.ice_rounds;
begin
  perform 1 from public.ice_games where room_id = p_room_id for update;
  select * into rd from public.ice_rounds where room_id = p_room_id and number = p_number for update;
  if rd.room_id is null or rd.phase <> 'demo' then
    return;
  end if;
  if rd.demo_participant is not null and not (rd.demo_participant = any(rd.failed)) then
    update public.ice_rounds set failed = failed || rd.demo_participant where room_id = p_room_id and number = p_number;
  end if;
  perform public._ice_start_demo(p_room_id, p_number);
end;
$$;

-- ── 참가자: 입찰 ─────────────────────────────────────────────

-- 사람마다 하나, 낮추기만. 첫 입찰이 bidding 과 60초 마감을 시작하고, 지금 최저보다 적은 수가 마감을 60초로 되돌린다.
-- 라운드 행을 for update 로 잡은 뒤에 최저를 읽고 시각을 재므로, 동시에 들어온 입찰은 잠금 순서대로 처리된다
create or replace function public.ice_bid(p_code text, p_value int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.ice_games;
  rd public.ice_rounds;
  v_now timestamptz;
  v_mine int;
  v_min int;
begin
  select * into g from public.ice_games where room_id = r.id for share;
  if g.room_id is not null then
    select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round for update;
  end if;
  v_now := clock_timestamp();
  if g.room_id is null or g.status <> 'playing' or rd.room_id is null or rd.phase not in ('thinking', 'bidding')
     or (rd.phase = 'bidding' and rd.deadline <= v_now) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if p_value is null or p_value < 1 or p_value > 30 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select b.value into v_mine from public.ice_bids b where b.room_id = r.id and b.round = rd.number and b.participant_id = p.id;
  if v_mine is not null and p_value >= v_mine then
    return jsonb_build_object('ok', false, 'reason', 'not_lower');
  end if;

  if rd.phase = 'thinking' then
    update public.ice_rounds set phase = 'bidding', deadline = v_now + interval '60 seconds'
    where room_id = r.id and number = rd.number;
  else
    select min(b.value) into v_min
    from public.ice_bids b join public.party_participants q on q.id = b.participant_id
    where b.room_id = r.id and b.round = rd.number and not q.kicked;
    if v_min is null or p_value < v_min then
      update public.ice_rounds set deadline = v_now + interval '60 seconds' where room_id = r.id and number = rd.number;
    end if;
  end if;

  insert into public.ice_bids (room_id, round, participant_id, value, bid_at)
  values (r.id, rd.number, p.id, p_value, v_now)
  on conflict (room_id, round, participant_id) do update set value = excluded.value, bid_at = excluded.bid_at;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_bid');
  return jsonb_build_object('ok', true, 'value', p_value);
end;
$$;

-- ── 마감 처리 ────────────────────────────────────────────────

-- 방 구성원 누구나(진행자·전광판·참가자) 부른다. 마감 전이면 아무것도 안 함.
-- bidding 마감 지남 → 첫 시연자, demo 마감 지남 → 지금 시연자 실패
create or replace function public.ice_tick(p_code text, p_number int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  g public.ice_games;
  rd public.ice_rounds;
begin
  if not (public._party_can_view(r.id)
          or exists (select 1 from public.party_participants p where p.room_id = r.id and p.uid = auth.uid() and not p.kicked)) then
    raise exception using message = 'not_participant';
  end if;
  -- 화면마다 자주 부르므로, 잠그기 전에 마감이 지났는지 먼저 본다
  select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = p_number;
  if rd.room_id is null or rd.phase not in ('bidding', 'demo') or rd.deadline is null or rd.deadline > clock_timestamp() then
    return;
  end if;

  select * into g from public.ice_games where room_id = r.id for update;
  if g.room_id is null or g.status <> 'playing' or p_number is distinct from g.round then
    return;
  end if;
  select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = p_number for update;
  if rd.deadline is null or rd.deadline > clock_timestamp() then
    return;
  end if;
  if rd.phase = 'bidding' then
    perform public._ice_start_demo(r.id, p_number);
  elsif rd.phase = 'demo' then
    perform public._ice_fail(r.id, p_number);
  end if;
end;
$$;

-- 진행자: 60초를 기다리지 않고 바로 시연으로. bidding 이 아니면 무시
create or replace function public.ice_close_bidding(p_code text, p_number int)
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
  if not found or rd.phase <> 'bidding' then
    return;
  end if;
  perform public._ice_start_demo(r.id, p_number);
end;
$$;

-- ── 참가자: 시연 ─────────────────────────────────────────────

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
  v_to := public._ice_slide(g.walls, v_pos, p_animal, p_dir);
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

-- 마지막 이동 하나를 취소(그 동물을 from 으로). 되돌린 횟수는 따로 센다
create or replace function public.ice_undo(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.ice_games;
  rd public.ice_rounds;
  v_last jsonb;
  v_pos int[];
begin
  select * into g from public.ice_games where room_id = r.id for update;
  if g.room_id is not null then
    select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round for update;
  end if;
  if g.room_id is null or g.status <> 'playing' or rd.room_id is null or rd.phase <> 'demo'
     or rd.demo_participant is distinct from p.id then
    return jsonb_build_object('ok', false, 'reason', 'not_demo');
  end if;
  if rd.deadline <= clock_timestamp() then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if jsonb_array_length(rd.demo_moves) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'empty');
  end if;

  v_last := rd.demo_moves -> (-1);
  v_pos := g.positions;
  v_pos[(v_last ->> 'a')::int + 1] := (v_last ->> 'from')::int;
  update public.ice_rounds set demo_moves = demo_moves - (-1), demo_undos = demo_undos + 1
  where room_id = r.id and number = rd.number;
  update public.ice_games set positions = v_pos where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_undo');
  return jsonb_build_object('ok', true, 'positions', to_jsonb(v_pos));
end;
$$;

create or replace function public.ice_give_up(p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  p public.party_participants := public._party_participant_for(r.id);
  g public.ice_games;
  rd public.ice_rounds;
begin
  select * into g from public.ice_games where room_id = r.id for update;
  if g.room_id is not null then
    select * into rd from public.ice_rounds x where x.room_id = r.id and x.number = g.round for update;
  end if;
  if g.room_id is null or g.status <> 'playing' or rd.room_id is null or rd.phase <> 'demo'
     or rd.demo_participant is distinct from p.id then
    return jsonb_build_object('ok', false, 'reason', 'not_demo');
  end if;
  perform public._ice_fail(r.id, rd.number);
  return jsonb_build_object('ok', true);
end;
$$;

-- ── 진행자 넘기기(…0023 에 demo 를 더함) ─────────────────────

-- thinking/bidding → 아무도 못 얻고 result(최적해 끝 위치), demo → 지금 시연자 실패. 이미 끝났거나 다른 라운드면 무시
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
  if not found or rd.phase = 'result' then
    return;
  end if;
  if rd.phase = 'demo' then
    perform public._ice_fail(r.id, rd.number);
    return;
  end if;
  perform public._ice_finish(r.id, rd.number, 'none', null, public._ice_none_positions(g.walls, rd));
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'ice_result');
end;
$$;

-- ── 내보내기 ─────────────────────────────────────────────────

-- 진행 중 라운드의 시연자를 내보내면 실패와 같이 처리. 입찰 중이면 목록에서 빠지므로 bump 만
create or replace function public._ice_kicked_demo()
returns trigger
language plpgsql security definer set search_path = public, extensions
as $$
declare
  g public.ice_games;
  rd public.ice_rounds;
begin
  select * into g from public.ice_games where room_id = new.room_id for update;
  if g.room_id is null or g.status <> 'playing' then
    return new;
  end if;
  select * into rd from public.ice_rounds x where x.room_id = new.room_id and x.number = g.round for update;
  if rd.room_id is null then
    return new;
  end if;
  if rd.phase = 'demo' and rd.demo_participant = new.id then
    perform public._ice_fail(new.room_id, rd.number);
  elsif rd.phase = 'bidding' then
    perform public._party_bump(new.room_id);
  end if;
  return new;
end;
$$;

create trigger ice_kicked_demo
after update of kicked on public.party_participants
for each row when (new.kicked and not old.kicked)
execute function public._ice_kicked_demo();

revoke all on function public._ice_slide(int[], int[], int, int), public._ice_start_demo(uuid, int),
  public._ice_fail(uuid, int), public._ice_kicked_demo()
  from public, anon, authenticated;
revoke all on function public.ice_bid(text, int), public.ice_tick(text, int), public.ice_close_bidding(text, int),
  public.ice_move(text, int, int), public.ice_undo(text), public.ice_give_up(text), public.ice_skip(text, int)
  from public, anon;
grant execute on function public.ice_bid(text, int), public.ice_tick(text, int), public.ice_close_bidding(text, int),
  public.ice_move(text, int, int), public.ice_undo(text), public.ice_give_up(text), public.ice_skip(text, int)
  to authenticated;

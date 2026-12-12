-- 기억 포커(데블스플랜)를 party 방에 더한다.
--  - 16장(4×4 자리 0..15)을 20초 외운 뒤 뒤집힌 판에서 두 자리를 골라, 공유 카드 3장과 합친 5장의 홀덤 족보로 겨룬다.
--  - 판마다 가장 높은 족보 모두 1점(문양은 비교하지 않는다). 방 참가자가 한 명뿐이면 16장으로 만들 수 있는 최고 족보일 때만 1점.
--  - 시간표: 문제를 낸 뒤 안내 5초 → 암기 20초 → pick_at(공유 카드 공개, 고르기 시작). 마감 = pick_at + time_limit.
--  - 참여자에게 16장은 외우는 동안에만(방 설정 show_puzzle), 공유 카드는 pick_at 부터, 공개 뒤에는 모두.
--  - 족보 값 = category*16^5 + 비교 숫자 5개를 16진 자리로(lib/game/memory-poker.ts 의 evaluateHand().value 와 같은 식).

alter table public.party_rooms drop constraint party_rooms_game_check;
alter table public.party_rooms add constraint party_rooms_game_check check (game in ('cube', 'rect', 'flag', 'poker'));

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
  if p_game is null or p_game not in ('cube', 'rect', 'flag', 'poker') then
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
  return query select v_code, v_host_secret, v_display_key;
end;
$$;

-- ── 족보 ────────────────────────────────────────────────────
-- 카드 숫자 2..14 (A = 14)
create or replace function public._poker_rank(p_card text)
returns int
language sql immutable
as $$
  select strpos('23456789TJQKA', left(p_card, 1)) + 1;
$$;

-- 5장의 족보 값(클수록 높다). 문양은 플러시 판정에만 쓴다
create or replace function public._poker_hand_value(p_cards text[])
returns int
language plpgsql immutable
as $$
declare
  v_ranks int[];
  v_groups int[];   -- 많이 나온 숫자 먼저, 같으면 높은 숫자 먼저(숫자만)
  v_counts int[];   -- 위 순서의 개수
  v_flush boolean;
  v_distinct int[];
  v_high int := 0;
  v_cat int;
  v_order int[];
  v_value int;
begin
  select array_agg(public._poker_rank(c) order by public._poker_rank(c) desc) into v_ranks from unnest(p_cards) c;
  select array_agg(r order by n desc, r desc), array_agg(n order by n desc, r desc) into v_groups, v_counts
    from (select x as r, count(*)::int as n from unnest(v_ranks) x group by x) g;
  v_flush := (select count(distinct right(c, 1)) from unnest(p_cards) c) = 1;
  select array_agg(distinct x order by x desc) into v_distinct from unnest(v_ranks) x;
  if cardinality(v_distinct) = 5 then
    if v_distinct[1] - v_distinct[5] = 4 then
      v_high := v_distinct[1];
    elsif v_distinct = array[14, 5, 4, 3, 2] then
      v_high := 5;  -- A-2-3-4-5
    end if;
  end if;

  if v_high > 0 and v_flush then
    v_cat := 8; v_order := array[v_high];
  elsif v_counts[1] = 4 then
    v_cat := 7; v_order := v_groups[1:2];
  elsif v_counts[1] = 3 and v_counts[2] = 2 then
    v_cat := 6; v_order := v_groups[1:2];
  elsif v_flush then
    v_cat := 5; v_order := v_ranks;
  elsif v_high > 0 then
    v_cat := 4; v_order := array[v_high];
  elsif v_counts[1] = 3 then
    v_cat := 3; v_order := v_groups;
  elsif v_counts[1] = 2 and v_counts[2] = 2 then
    v_cat := 2; v_order := v_groups;
  elsif v_counts[1] = 2 then
    v_cat := 1; v_order := v_groups;
  else
    v_cat := 0; v_order := v_ranks;
  end if;

  v_value := v_cat;
  for i in 1..5 loop
    v_value := v_value * 16 + coalesce(v_order[i], 0);
  end loop;
  return v_value;
end;
$$;

-- 답(고른 두 자리)의 족보 값. 서로 다른 두 자리가 아니면 null
create or replace function public._poker_answer_value(p_puzzle jsonb, p_picks text[])
returns int
language sql immutable
as $$
  select case when p_picks is null or cardinality(p_picks) <> 2 or p_picks[1] = p_picks[2] then null
    else public._poker_hand_value(array[
      p_puzzle -> 'board' ->> p_picks[1]::int,
      p_puzzle -> 'board' ->> p_picks[2]::int,
      p_puzzle -> 'shared' ->> 0,
      p_puzzle -> 'shared' ->> 1,
      p_puzzle -> 'shared' ->> 2]) end;
$$;

-- 16장 중 두 장(120가지)으로 만들 수 있는 최고 족보 값
create or replace function public._poker_best_value(p_puzzle jsonb)
returns int
language sql immutable
as $$
  select max(public._poker_answer_value(p_puzzle, array[i::text, j::text]))
    from generate_series(0, 15) i, generate_series(0, 15) j where i < j;
$$;

-- 기억 포커 라운드를 낸다. 진행자가 고른 16장(자리 순서)과 공유 카드 3장을 받아 검사한다
create or replace function public.party_open_poker_round(p_code text, p_board text[], p_shared text[])
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  v_pick_at timestamptz;
begin
  perform public._party_require_host(r.id);
  if r.game <> 'poker' then
    raise exception using message = 'invalid_game';
  end if;
  if p_board is null or p_shared is null or cardinality(p_board) <> 16 or cardinality(p_shared) <> 3
     or exists (select 1 from unnest(p_board || p_shared) c where c is null or c !~ '^[2-9TJQKA][shdc]$')
     or (select count(distinct c) from unnest(p_board || p_shared) c) <> 19 then
    raise exception using message = 'invalid_puzzle';
  end if;

  v_pick_at := now() + interval '25 seconds';
  rd := public._party_current_round(r.id);
  insert into public.party_rounds (room_id, number, difficulty, puzzle, answer, deadline, match_no, pick_at, max_picks)
  values (
    r.id,
    coalesce(rd.number, 0) + 1,
    'standard',
    jsonb_build_object('board', to_jsonb(p_board), 'shared', to_jsonb(p_shared)),
    2,
    case when r.time_limit > 0 then v_pick_at + make_interval(secs => r.time_limit) end,
    r.match_no,
    v_pick_at,
    2
  );
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'round_opened');
end;
$$;

-- 고르기 제출: 기억 포커는 서로 다른 두 자리
create or replace function public.party_submit_picks(p_round_id uuid, p_picks text[])
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.party_rounds;
  p public.party_participants;
  v_picks text[];
begin
  select * into rd from public.party_rounds where id = p_round_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  p := public._party_participant_for(rd.room_id);

  if rd.id <> (public._party_current_round(rd.room_id)).id then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  if rd.pick_at is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value');
  end if;
  if not public._party_in_round(rd, p.id) then
    return jsonb_build_object('ok', false, 'reason', 'not_in_round');
  end if;
  if public._party_closed(rd) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if now() < rd.pick_at then
    return jsonb_build_object('ok', false, 'reason', 'not_open');
  end if;

  if rd.puzzle ? 'board' then
    -- 기억 포커: 판의 서로 다른 두 자리(0..15)
    if p_picks is null or cardinality(p_picks) <> 2 or p_picks[1] = p_picks[2]
       or exists (select 1 from unnest(p_picks) x where x is null or x !~ '^([0-9]|1[0-5])$') then
      return jsonb_build_object('ok', false, 'reason', 'invalid_value');
    end if;
    v_picks := p_picks;
  else
    select coalesce(array_agg(distinct x), '{}') into v_picks from unnest(coalesce(p_picks, '{}')) x;
    if cardinality(v_picks) > rd.max_picks
       or exists (select 1 from unnest(v_picks) x where not (rd.puzzle -> 'grid') ? x) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_value');
    end if;
  end if;

  insert into public.party_answers (round_id, participant_id, value, picks)
  values (rd.id, p.id, cardinality(v_picks), v_picks)
  on conflict (round_id, participant_id) do update set value = excluded.value, picks = excluded.picks, submitted_at = now();

  perform public._party_bump(rd.room_id);
  return jsonb_build_object('ok', true, 'picks', to_jsonb(v_picks));
end;
$$;

-- 라운드 정보: 기억 포커 참여자 공개 범위
create or replace function public._party_round_view(rd public.party_rounds, p_full boolean, p_show boolean)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  v_puzzle jsonb;
  v_memorize_end timestamptz;
begin
  if rd.id is null then
    return null;
  end if;
  if rd.revealed_at is not null or p_full then
    v_puzzle := rd.puzzle;
  elsif rd.pick_at is null then
    v_puzzle := case when p_show then rd.puzzle end;
  elsif rd.puzzle ? 'board' then
    -- 기억 포커 참여자: 16장은 외우는 동안에만(설정이 켜져 있을 때), 공유 카드는 고르기 시작부터
    v_puzzle := jsonb_build_object(
      'board', case when p_show and now() < rd.pick_at then rd.puzzle -> 'board' end,
      'shared', case when now() >= rd.pick_at then rd.puzzle -> 'shared' end);
  else
    v_memorize_end := rd.pick_at - make_interval(secs => (select c.wait_ms from public._flag_config(rd.difficulty) c) / 1000.0);
    v_puzzle := jsonb_build_object(
      'shown', case when p_show and now() < v_memorize_end then rd.puzzle -> 'shown' end,
      'grid', case when now() >= rd.pick_at then rd.puzzle -> 'grid' end);
  end if;
  return jsonb_build_object(
    'id', rd.id,
    'number', rd.number,
    'difficulty', rd.difficulty,
    'puzzle', v_puzzle,
    'answer', case when rd.revealed_at is not null then rd.answer end,
    'remaining_ms', case when rd.deadline is not null then public._remaining_ms(rd.deadline) end,
    'revealed', rd.revealed_at is not null,
    'closed', public._party_closed(rd),
    'overtime', rd.overtime,
    'stage_no', rd.stage_no,
    'participants', to_jsonb(rd.participants),
    'max_picks', rd.max_picks,
    'elapsed_ms', floor(extract(epoch from (now() - rd.opened_at)) * 1000)::bigint,
    'pick_ms', case when rd.pick_at is not null then floor(extract(epoch from (rd.pick_at - now())) * 1000)::bigint end
  );
end;
$$;

-- 공개와 채점: 기억 포커 분기
create or replace function public.party_reveal(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  v_target int;
begin
  select * into rd from public.party_rounds where room_id = r.id order by number desc limit 1 for update;
  if not found then
    return;
  end if;
  if not public._party_is_host(r.id) then
    if not (rd.deadline is not null and rd.deadline <= now() and public.is_party_room_member(r.code)) then
      raise exception using message = 'not_host';
    end if;
  end if;
  if rd.revealed_at is not null then
    return;
  end if;
  if rd.pick_at is not null and now() < rd.pick_at then
    raise exception using message = 'too_early';
  end if;

  if rd.puzzle ? 'board' then
    -- 기억 포커: 고른 두 장 + 공유 세 장의 족보 값. 가장 높은 값과 같은 사람 모두 1점.
    -- 방 참가자가 한 명뿐이면 16장으로 만들 수 있는 최고 족보와 같을 때만 1점(연습 규칙)
    if (select count(*) from public.party_participants x where x.room_id = r.id and not x.kicked) = 1 then
      v_target := public._poker_best_value(rd.puzzle);
    else
      select max(public._poker_answer_value(rd.puzzle, a.picks)) into v_target from public.party_answers a where a.round_id = rd.id;
    end if;
    update public.party_answers a set
      points = case when public._poker_answer_value(rd.puzzle, a.picks) = v_target then 1 else 0 end,
      correct = public._poker_answer_value(rd.puzzle, a.picks) = v_target
     where a.round_id = rd.id;
  elsif rd.pick_at is null then
    update public.party_answers set correct = (value = rd.answer), points = case when value = rd.answer then 1 else 0 end
     where round_id = rd.id;
  else
    update public.party_answers a set
      points = (select count(*) from unnest(coalesce(a.picks, '{}')) x where (rd.puzzle -> 'shown') ? x),
      correct = (select count(*) from unnest(coalesce(a.picks, '{}')) x where (rd.puzzle -> 'shown') ? x) > 0
     where a.round_id = rd.id;
  end if;
  if not rd.overtime then
    update public.party_participants p set score = p.score + a.points
      from public.party_answers a
     where a.round_id = rd.id and a.participant_id = p.id and not p.kicked;
  end if;
  update public.party_rounds set revealed_at = now() where id = rd.id;

  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'revealed');
end;
$$;

-- 참여자 화면: 공개 뒤 결과에 id 와 고른 자리도
create or replace function public.party_get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  p public.party_participants;
  a public.party_answers;
  v_joined boolean;
  v_revealed boolean;
begin
  rd := public._party_current_round(r.id);
  v_revealed := rd.revealed_at is not null;
  select * into p from public.party_participants where room_id = r.id and uid = auth.uid();
  v_joined := found and not p.kicked;
  if v_joined and rd.id is not null then
    select * into a from public.party_answers where round_id = rd.id and participant_id = p.id;
  end if;

  return jsonb_build_object(
    'game', r.game,
    'joined', coalesce(v_joined, false),
    'kicked', coalesce(p.kicked, false),
    'participant', case when v_joined then jsonb_build_object('id', p.id, 'name', p.name, 'score', p.score) end,
    'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit),
    'round', case when v_joined then public._party_round_view(rd, false, r.show_puzzle) end,
    'in_round', case when v_joined and rd.id is not null then public._party_in_round(rd, p.id) end,
    'my_answer', case when a.round_id is not null then
      jsonb_build_object('value', a.value, 'picks', to_jsonb(a.picks),
        'correct', case when v_revealed then a.correct end, 'points', case when v_revealed then a.points end) end,
    'participant_count', (select count(*) from public.party_participants x where x.room_id = r.id and not x.kicked),
    'round_participant_count', case when rd.id is null then 0 else (
      select count(*) from public.party_participants x where x.room_id = r.id and not x.kicked and public._party_in_round(rd, x.id)) end,
    'submitted_count', case when rd.id is null then 0 else (
      select count(*) from public.party_answers x
      join public.party_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked) end,
    'results', case when v_joined and v_revealed then coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'value', x.value, 'picks', to_jsonb(x.picks), 'correct', x.correct, 'points', x.points)
                       order by x.points desc nulls last, x.correct desc, abs(x.value - rd.answer), y.name)
      from public.party_answers x
      join public.party_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked), '[]'::jsonb) end,
    'standings', case when v_joined then coalesce((
      select jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'score', y.score) order by y.score desc, y.joined_at)
      from public.party_participants y where y.room_id = r.id and not y.kicked), '[]'::jsonb) end,
    'history', case when v_joined and r.game = 'flag' then public._party_history(r, false) end
  );
end;
$$;

revoke all on function public._poker_rank(text), public._poker_hand_value(text[]), public._poker_answer_value(jsonb, text[]),
  public._poker_best_value(jsonb) from public, anon, authenticated;

revoke all on function public.party_open_poker_round(text, text[], text[]) from public, anon;
grant execute on function public.party_open_poker_round(text, text[], text[]) to authenticated;

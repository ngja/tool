-- 만국기(flag) 온라인 방. party_* 방·참여자·전광판은 그대로 쓰고, 라운드 진행만 만국기 방식으로 더한다.
--  - 모든 화면이 같은 시간표를 따른다: 문제를 낸 시각(opened_at)부터 안내 5초 → 국기 N개 × 1초 × 3번(반복 사이 1초)
--    → 대기 10초 → 고르기(pick_at). 서버는 pick_at 전에는 고른 답을 받지 않는다.
--  - 참여자에게는 외울 국기(shown)를 외우는 동안에만(방 설정 show_puzzle 이 켜져 있을 때), 고르는 판(grid)은 pick_at 뒤에만 준다.
--  - 답은 고른 국기 목록(picks), 점수는 맞힌 국기 수(points). 정규 라운드 점수만 participants.score 에 더하고,
--    연장전(overtime)은 그 라운드 점수로만 가린다. 경기(match_no)마다 점수와 기록을 새로 시작한다.
-- 시간 상수는 lib/game/flag-memory.ts 의 FLAG_LEAD_MS·FLAG_LAP_GAP_MS·FLAG_DIFFICULTIES 와 같아야 한다.

-- ── 테이블 변경 ──────────────────────────────────────────────
alter table public.party_rooms drop constraint party_rooms_game_check;
alter table public.party_rooms add constraint party_rooms_game_check check (game in ('cube', 'rect', 'flag'));
alter table public.party_rooms add column match_no int not null default 1;

alter table public.party_rounds
  add column match_no int not null default 1,
  add column overtime boolean not null default false,
  -- 이 라운드에 참가하는 사람(null = 방 전체). 연장전은 동점자만
  add column participants uuid[],
  -- 정규 라운드 번호 또는 연장전 번호(진행자가 정한다, 표시용)
  add column stage_no int check (stage_no between 1 and 99),
  -- 만국기: 고르기를 시작하는 시각과 고를 수 있는 최대 개수(다른 게임은 null)
  add column pick_at timestamptz,
  add column max_picks int check (max_picks between 1 and 36);

alter table public.party_answers
  add column picks text[],
  add column points int;

-- ── 만국기 규칙 ─────────────────────────────────────────────
-- 난이도별 (외울 국기 수, 판 칸 수, 고를 수 있는 수). 국기 1개 1초, 3번 반복, 반복 사이 1초, 안내 5초, 대기 10초
create or replace function public._flag_config(p_difficulty text, out show_n int, out grid_n int, out picks_n int, out memorize_ms int, out wait_ms int, out lead_ms int)
language plpgsql immutable
as $$
begin
  case p_difficulty
    when 'easy' then show_n := 5; grid_n := 16; picks_n := 3;
    when 'normal' then show_n := 10; grid_n := 25; picks_n := 5;
    when 'hard' then show_n := 12; grid_n := 36; picks_n := 6;
    else raise exception using message = 'invalid_puzzle';
  end case;
  memorize_ms := 3 * show_n * 1000 + 2 * 1000;
  wait_ms := 10000;
  lead_ms := 5000;
end;
$$;

-- 이 라운드에 참가하는 사람인지
create or replace function public._party_in_round(rd public.party_rounds, p_participant_id uuid)
returns boolean
language sql stable
as $$
  select rd.participants is null or p_participant_id = any (rd.participants);
$$;

-- ── 방 만들기: flag 허용(고르기 제한 시간 기본 30초) ───────────────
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
  if p_game is null or p_game not in ('cube', 'rect', 'flag') then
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

-- 숫자 답 게임(큐브·네모) 전용으로 남긴다: 만국기 방에서는 party_open_flag_round 를 쓴다
create or replace function public.party_open_round(p_code text, p_difficulty text, p_puzzle jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  v_answer int;
begin
  perform public._party_require_host(r.id);
  v_answer := public._party_answer(r.game, p_difficulty, p_puzzle);
  rd := public._party_current_round(r.id);
  insert into public.party_rounds (room_id, number, difficulty, puzzle, answer, deadline, match_no)
  values (
    r.id,
    coalesce(rd.number, 0) + 1,
    p_difficulty,
    p_puzzle,
    v_answer,
    case when r.time_limit > 0 then now() + make_interval(secs => r.time_limit) end,
    r.match_no
  );
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'round_opened');
end;
$$;

-- 만국기 라운드를 낸다. 진행자가 고른 국기(외울 국기 shown, 판 grid)와 참가자(연장전이면 동점자)를 받아 검사한다
create or replace function public.party_open_flag_round(
  p_code text, p_difficulty text, p_shown text[], p_grid text[],
  p_overtime boolean default false, p_stage_no int default 1, p_participants uuid[] default null)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  cfg record;
  v_pick_at timestamptz;
begin
  perform public._party_require_host(r.id);
  if r.game <> 'flag' then
    raise exception using message = 'invalid_game';
  end if;
  select * into cfg from public._flag_config(p_difficulty);
  if p_shown is null or p_grid is null
     or cardinality(p_shown) <> cfg.show_n or cardinality(p_grid) <> cfg.grid_n
     or exists (select 1 from unnest(p_grid) g where g is null or g !~ '^[a-z]{2}$')
     or (select count(distinct g) from unnest(p_grid) g) <> cfg.grid_n
     or (select count(distinct s) from unnest(p_shown) s) <> cfg.show_n
     or not (p_shown <@ p_grid) then
    raise exception using message = 'invalid_puzzle';
  end if;
  if p_stage_no is null or p_stage_no not between 1 and 99 then
    raise exception using message = 'invalid_puzzle';
  end if;
  if p_participants is not null and (
       cardinality(p_participants) = 0
       or exists (
         select 1 from unnest(p_participants) x
         where not exists (select 1 from public.party_participants p where p.id = x and p.room_id = r.id and not p.kicked))) then
    raise exception using message = 'invalid_participants';
  end if;

  v_pick_at := now() + make_interval(secs => (cfg.lead_ms + cfg.memorize_ms + cfg.wait_ms) / 1000.0);
  rd := public._party_current_round(r.id);
  insert into public.party_rounds (room_id, number, difficulty, puzzle, answer, deadline, match_no, overtime, participants, stage_no, pick_at, max_picks)
  values (
    r.id,
    coalesce(rd.number, 0) + 1,
    p_difficulty,
    jsonb_build_object('shown', to_jsonb(p_shown), 'grid', to_jsonb(p_grid)),
    cfg.picks_n,
    case when r.time_limit > 0 then v_pick_at + make_interval(secs => r.time_limit) end,
    r.match_no,
    coalesce(p_overtime, false),
    p_participants,
    p_stage_no,
    v_pick_at,
    cfg.picks_n
  );
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'round_opened');
end;
$$;

-- 숫자 답 제출: 만국기 라운드에는 쓸 수 없다
create or replace function public.party_submit_answer(p_round_id uuid, p_value int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.party_rounds;
  p public.party_participants;
begin
  select * into rd from public.party_rounds where id = p_round_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  p := public._party_participant_for(rd.room_id);

  if rd.id <> (public._party_current_round(rd.room_id)).id then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  if public._party_closed(rd) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if rd.pick_at is not null or p_value is null or p_value not between 0 and 9999 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value');
  end if;

  insert into public.party_answers (round_id, participant_id, value)
  values (rd.id, p.id, p_value)
  on conflict (round_id, participant_id) do update set value = excluded.value, submitted_at = now();

  perform public._party_bump(rd.room_id);
  return jsonb_build_object('ok', true, 'value', p_value);
end;
$$;

-- 만국기 답(고른 국기) 제출. 고르기 시간(pick_at 이후, 마감 전)에만, 판에 있는 국기를 최대 개수까지. 마감 전까지 고칠 수 있다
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

  select coalesce(array_agg(distinct x), '{}') into v_picks from unnest(coalesce(p_picks, '{}')) x;
  if cardinality(v_picks) > rd.max_picks
     or exists (select 1 from unnest(v_picks) x where not (rd.puzzle -> 'grid') ? x) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value');
  end if;

  insert into public.party_answers (round_id, participant_id, value, picks)
  values (rd.id, p.id, cardinality(v_picks), v_picks)
  on conflict (round_id, participant_id) do update set value = excluded.value, picks = excluded.picks, submitted_at = now();

  perform public._party_bump(rd.room_id);
  return jsonb_build_object('ok', true, 'picks', to_jsonb(v_picks));
end;
$$;

-- 정답 공개와 채점. 숫자 답은 맞으면 1점, 만국기는 맞힌 국기 수. 정규 라운드 점수만 누적한다.
-- 진행자는 언제든(만국기는 고르기 시작 뒤), 다른 구성원은 마감 시각이 지난 뒤에만
create or replace function public.party_reveal(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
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

  if rd.pick_at is null then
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

-- 점수 초기화 = 새 경기. 만국기의 라운드 기록(history)도 새 경기부터 다시 센다
create or replace function public.party_reset_scores(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  perform public._party_require_host(r.id);
  update public.party_participants set score = 0 where room_id = r.id;
  update public.party_rooms set match_no = match_no + 1 where id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'participant_updated');
end;
$$;

-- ── 조회 ────────────────────────────────────────────────────
-- 라운드 정보. p_full = 진행자·전광판(문제 전체), 아니면 참여자(p_show = 방 설정 show_puzzle).
-- 만국기 참여자는 외우는 동안에만 shown(설정이 켜져 있을 때), 고르기 시작 뒤에만 grid 를 받는다. 공개 뒤에는 모두 받는다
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
  else
    v_memorize_end := rd.pick_at - interval '10 seconds';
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

-- 지금 경기에서 공개까지 끝난 라운드 기록(번호 순). 점수는 참여자 id 별. p_with_grid 면 판 국기도(진행자: 다음 라운드에서 겹치지 않게)
create or replace function public._party_history(p_room public.party_rooms, p_with_grid boolean)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'number', x.number,
      'overtime', x.overtime,
      'stage_no', x.stage_no,
      'participants', to_jsonb(x.participants),
      'scores', coalesce((select jsonb_object_agg(a.participant_id, a.points) from public.party_answers a where a.round_id = x.id), '{}'::jsonb),
      'grid', case when p_with_grid then x.puzzle -> 'grid' end) order by x.number), '[]'::jsonb)
  from public.party_rounds x
  where x.room_id = p_room.id and x.match_no = p_room.match_no and x.revealed_at is not null;
$$;

-- 진행자·전광판
create or replace function public.party_get_room_view(p_code text, p_known_version int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  v_revealed boolean;
begin
  if not public._party_can_view(r.id) then
    raise exception using message = 'not_host';
  end if;
  if p_known_version is not null and p_known_version = r.state_version then
    return jsonb_build_object('changed', false, 'version', r.state_version);
  end if;
  rd := public._party_current_round(r.id);
  v_revealed := rd.revealed_at is not null;

  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object(
      'code', r.code,
      'game', r.game,
      'match_no', r.match_no,
      'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit, 'max_participants', r.max_participants)),
    'round', public._party_round_view(rd, true, true),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'submitted', a.participant_id is not null,
        'in_round', rd.id is null or public._party_in_round(rd, p.id),
        'answer', case when v_revealed then a.value end,
        'correct', case when v_revealed then a.correct end,
        'picks', case when v_revealed then to_jsonb(a.picks) end,
        'points', case when v_revealed then a.points end) order by p.score desc, p.joined_at)
      from public.party_participants p
      left join public.party_answers a on a.round_id = rd.id and a.participant_id = p.id
      where p.room_id = r.id and not p.kicked), '[]'::jsonb),
    'participant_count', (select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked),
    'round_participant_count', case when rd.id is null then 0 else (
      select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked and public._party_in_round(rd, p.id)) end,
    'submitted_count', case when rd.id is null then 0 else (
      select count(*) from public.party_answers a
      join public.party_participants p on p.id = a.participant_id
      where a.round_id = rd.id and not p.kicked) end,
    'history', case when r.game = 'flag' then public._party_history(r, true) end
  );
end;
$$;

-- 참여자 본인 시점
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
      select jsonb_agg(jsonb_build_object('name', y.name, 'value', x.value, 'correct', x.correct, 'points', x.points)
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

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._flag_config(text), public._party_in_round(public.party_rounds, uuid),
  public._party_round_view(public.party_rounds, boolean, boolean), public._party_history(public.party_rooms, boolean)
  from public, anon, authenticated;

revoke all on function public.party_open_flag_round(text, text, text[], text[], boolean, int, uuid[]),
  public.party_submit_picks(uuid, text[]) from public, anon;
grant execute on function public.party_open_flag_round(text, text, text[], text[], boolean, int, uuid[]),
  public.party_submit_picks(uuid, text[]) to authenticated;

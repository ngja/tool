-- 만국기 규칙 바꾸기
--  - 국기 반복 사이에 쉬지 않고 바로 이어서 보여 준다(반복 사이 1초 없앰)
--  - 다 보여 준 뒤 고르기까지 대기 10초 → 3초
--  - 고르는 판에는 외울 국기 중 고를 수 있는 개수(하 3, 중 5, 상 6)만 섞는다(전에는 외울 국기 전부)
-- 채점(고른 국기 중 외울 국기의 수)은 그대로. 참여자가 외울 국기를 받는 시간은 대기 시작 전까지.

-- ── 만국기 규칙 ─────────────────────────────────────────────
-- 난이도별 (외울 국기 수, 판 칸 수, 판에 섞는 외울 국기 수 = 고를 수 있는 수). 국기 1개 1초, 3번 이어서, 안내 5초, 대기 3초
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
  memorize_ms := 3 * show_n * 1000;
  wait_ms := 3000;
  lead_ms := 5000;
end;
$$;

-- 만국기 라운드를 낸다. 판에는 외울 국기가 정확히 picks_n 개 있어야 한다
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
     or exists (select 1 from unnest(p_shown) s where s is null or s !~ '^[a-z]{2}$')
     or (select count(distinct s) from unnest(p_shown) s) <> cfg.show_n
     or (select count(*) from unnest(p_grid) g where g = any(p_shown)) <> cfg.picks_n then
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

-- 라운드 정보(외울 국기는 대기가 시작되기 전까지만)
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

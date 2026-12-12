-- 서버 쪽 작은 문제 정리.
-- 1) 기억 포커인지는 문제 모양(puzzle ? 'board')이 아니라 방의 게임 종류로 구별한다: 큐브 방 문제에 board 키가 섞여도 큐브로 채점(제출·조회·공개).
-- 2) 기억 포커 휴대폰은 16장을 안내 5초 동안엔 받지 않고 외우는 20초 동안에만 받는다(MEMORIZE_MS = 20초, pick_at 기준).
--    만국기는 휴대폰이 안내 시간에 국기 그림을 미리 받아 두어야 해서 그대로 둔다.
-- 3) party_close_room: 아직 열린 방일 때만 닫아, 동시에 두 번 닫아도 알림은 한 번.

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

  if (select game from public.party_rooms where id = rd.room_id) = 'poker' then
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
  elsif (select game from public.party_rooms where id = rd.room_id) = 'poker' then
    -- 기억 포커 참여자: 16장은 외우는 20초 동안에만(설정이 켜져 있을 때, 안내 5초 동안은 보내지 않는다), 공유 카드는 고르기 시작부터
    v_puzzle := jsonb_build_object(
      'board', case when p_show and now() >= rd.pick_at - interval '20 seconds' and now() < rd.pick_at then rd.puzzle -> 'board' end,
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

  if r.game = 'poker' then
    -- 기억 포커: 고른 두 장 + 공유 세 장의 족보 값. 가장 높은 값과 같은 사람 모두 1점.
    -- 방 참가자가 한 명뿐이면 16장으로 만들 수 있는 최고 족보와 같을 때만 1점(연습 규칙)
    if (select count(*) from public.party_participants x where x.room_id = r.id and not x.kicked) = 1 then
      v_target := public._poker_best_value(rd.puzzle);
    else
      -- 내보낸 사람의 답은 승부에서 뺀다
      select max(public._poker_answer_value(rd.puzzle, a.picks)) into v_target
        from public.party_answers a
        join public.party_participants x on x.id = a.participant_id and not x.kicked
       where a.round_id = rd.id;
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

create or replace function public.party_close_room(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms;
begin
  select * into r from public.party_rooms
  where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if not found then
    raise exception using message = 'room_not_found';
  end if;
  perform public._party_require_host(r.id);
  -- 아직 열려 있을 때만 닫는다: 거의 동시에 두 번 눌러도 실제로 닫은 한 번만 알림을 보낸다
  update public.party_rooms set closed_at = now() where id = r.id and closed_at is null;
  if not found then
    return;
  end if;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'closed');
end;
$$;

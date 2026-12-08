-- 참여자 한 명에게만 필요한 신호는 개인 토픽 room:{CODE}:{participant_id} 로 보낸다.
-- 방 전체 Broadcast 는 1+N 건이 들어 초당 100건 한도를 쉽게 넘기 때문이다.
-- 채널 권한은 기존 정책(split_part(topic, ':', 2) = 방 코드)이 그대로 적용된다. payload 에 결과·이름은 없다.

create or replace function public._notify_participant(p_room_id uuid, p_participant_id uuid, p_kind text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms;
  rd public.rounds;
begin
  select * into r from public.rooms where id = p_room_id;
  rd := public._current_round(p_room_id);
  perform realtime.send(
    jsonb_build_object('kind', p_kind, 'round_id', rd.id, 'round_number', rd.number, 'status', rd.status),
    'room_event',
    'room:' || r.code || ':' || p_participant_id,
    true
  );
end;
$$;

revoke all on function public._notify_participant(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.adjust_score(p_participant_id uuid, p_delta int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.participants := public._participant_as_host(p_participant_id);
begin
  update public.participants set score = score + coalesce(p_delta, 0) where id = p.id;
  perform public._bump(p.room_id);
  perform public._notify_participant(p.room_id, p.id, 'participant_updated');
end;
$$;

create or replace function public.clear_penalty(p_participant_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.participants := public._participant_as_host(p_participant_id);
begin
  update public.participants set penalty_until = null where id = p.id;
  perform public._bump(p.room_id);
  perform public._notify_participant(p.room_id, p.id, 'participant_updated');
end;
$$;

-- 판정: 결과 비공개에서 오답이면 다른 참여자 화면은 바뀔 것이 없으므로(차례는 공개되지 않음)
-- 판정받은 사람(패널티 표시)에게만 보낸다. 정답은 라운드를 마감하므로 방 전체에 보낸다.
create or replace function public.judge(p_buzz_id bigint, p_correct boolean)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  b public.buzzes;
  rd public.rounds;
  r public.rooms;
begin
  select * into b from public.buzzes where id = p_buzz_id;
  if not found then
    raise exception using message = 'buzz_not_found';
  end if;
  select * into rd from public.rounds where id = b.round_id for update;
  select * into r from public.rooms where id = rd.room_id;
  perform public._require_host(r.id);

  if b.result is not null or rd.finished_at is not null or rd.id <> (public._current_round(r.id)).id then
    return;
  end if;

  if p_correct then
    update public.buzzes set result = 'correct' where id = b.id;
    if r.scoring_enabled then
      update public.participants set score = score + 1 where id = b.participant_id;
    end if;
    update public.rounds
       set winner_participant_id = b.participant_id,
           finished_at = now(),
           current_turn_participant_id = null,
           status = case when status = 'open' then 'closed' else status end,
           closed_at = coalesce(closed_at, now())
     where id = rd.id;
  else
    update public.buzzes set result = 'wrong' where id = b.id;
    if r.penalty_enabled then
      update public.participants
         set penalty_until = now() + make_interval(secs => r.penalty_seconds)
       where id = b.participant_id;
    end if;
    if rd.current_turn_participant_id is null or rd.current_turn_participant_id = b.participant_id then
      update public.rounds
         set current_turn_participant_id = case when r.pass_on_wrong then public._next_turn(rd.id) end
       where id = rd.id;
    end if;
  end if;

  perform public._bump(r.id);
  if p_correct or r.send_results_to_participants then
    perform public._notify(r.id, 'judged');
  else
    perform public._notify_participant(r.id, b.participant_id, 'judged');
  end if;
end;
$$;

-- 20261209000006 의 judge 는 원격에 이미 적용됐다. 그 파일에서 뺀 "잠금 뒤 부저 재조회" 를
-- 원격에서도 되돌리려고 같은 본문을 다시 적용한다(동작은 Task 4 의 judge 와 같고 신호 분기만 다르다).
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

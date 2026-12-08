-- 진행자의 패널티 해제·점수 조정도 참여자 화면에 알린다(participant_updated)

create or replace function public.adjust_score(p_participant_id uuid, p_delta int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.participants := public._participant_as_host(p_participant_id);
begin
  update public.participants set score = score + coalesce(p_delta, 0) where id = p.id;
  perform public._bump(p.room_id);
  perform public._notify(p.room_id, 'participant_updated');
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
  perform public._notify(p.room_id, 'participant_updated');
end;
$$;

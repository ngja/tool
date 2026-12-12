-- 기억 포커: 판의 최고 족보를 정할 때 내보낸 참가자의 답은 빼도록 party_reveal 을 고친다.
-- (0014 에서는 내보낸 사람이 가장 좋은 패를 냈으면 남은 사람 누구도 그 값과 같을 수 없어 아무도 점수를 못 받았다)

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

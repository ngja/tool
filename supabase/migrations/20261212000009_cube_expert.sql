-- 큐브 세기: 최상(expert) 난이도 추가. 최상은 7x7 판, 최대 6층이라 기존 heights 검사(8x8, 0~9) 범위 안이다

alter table public.cube_rounds drop constraint if exists cube_rounds_difficulty_check;
alter table public.cube_rounds add constraint cube_rounds_difficulty_check
  check (difficulty in ('easy', 'normal', 'hard', 'expert'));

create or replace function public.cube_open_round(p_code text, p_difficulty text, p_heights jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
  rd public.cube_rounds;
  v_total int;
begin
  perform public._cube_require_host(r.id);
  if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard', 'expert') then
    raise exception using message = 'invalid_puzzle';
  end if;
  v_total := public._cube_total(p_heights);
  rd := public._cube_current_round(r.id);
  insert into public.cube_rounds (room_id, number, difficulty, heights, total, deadline)
  values (
    r.id,
    coalesce(rd.number, 0) + 1,
    p_difficulty,
    p_heights,
    v_total,
    case when r.time_limit > 0 then now() + make_interval(secs => r.time_limit) end
  );
  perform public._cube_bump(r.id);
  perform public._cube_notify(r.id, 'round_opened');
end;
$$;

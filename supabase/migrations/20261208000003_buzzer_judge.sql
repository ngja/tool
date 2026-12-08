-- 온라인 부저: 판정, 점수, 패널티, 설정, 내보내기 RPC

-- 판정받지 않은 가장 빠른 부저의 참여자(내보낸 사람 제외). 없으면 null.
create or replace function public._next_turn(p_round_id uuid)
returns uuid
language sql stable security definer set search_path = public, extensions
as $$
  select b.participant_id
  from public.buzzes b
  join public.participants p on p.id = b.participant_id
  where b.round_id = p_round_id and b.result is null and not p.kicked
  order by b.pressed_at, b.id
  limit 1;
$$;

-- 진행자 권한을 확인하고 참여자 행을 돌려준다
create or replace function public._participant_as_host(p_participant_id uuid)
returns public.participants
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  p public.participants;
begin
  select * into p from public.participants where id = p_participant_id;
  if not found then
    raise exception using message = 'not_participant';
  end if;
  perform public._require_host(p.room_id);
  return p;
end;
$$;

-- ── 판정 ────────────────────────────────────────────────────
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

  -- 이미 판정됐거나 끝난 라운드, 지난 라운드는 바꾸지 않는다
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
    -- 차례였던 사람(또는 차례가 빈 상태)을 판정했을 때만 차례를 다시 정한다
    if rd.current_turn_participant_id is null or rd.current_turn_participant_id = b.participant_id then
      update public.rounds
         set current_turn_participant_id = case when r.pass_on_wrong then public._next_turn(rd.id) end
       where id = rd.id;
    end if;
  end if;

  perform public._bump(r.id);
  perform public._notify(r.id, 'judged');
end;
$$;

-- ── 점수 / 패널티 ────────────────────────────────────────────
create or replace function public.adjust_score(p_participant_id uuid, p_delta int)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.participants := public._participant_as_host(p_participant_id);
begin
  update public.participants set score = score + coalesce(p_delta, 0) where id = p.id;
  perform public._bump(p.room_id);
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
end;
$$;

-- ── 내보내기 ────────────────────────────────────────────────
create or replace function public.kick(p_participant_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.participants := public._participant_as_host(p_participant_id);
  r public.rooms;
  rd public.rounds;
begin
  select * into r from public.rooms where id = p.room_id;
  update public.participants set kicked = true where id = p.id;

  select * into rd from public.rounds where id = (public._current_round(r.id)).id for update;
  if rd.current_turn_participant_id = p.id then
    update public.rounds
       set current_turn_participant_id = case when r.pass_on_wrong then public._next_turn(rd.id) end
     where id = rd.id;
  end if;

  perform public._bump(r.id);
  perform public._notify(r.id, 'kicked');
end;
$$;

-- ── 설정 ────────────────────────────────────────────────────
create or replace function public.update_settings(p_code text, p_settings jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  s jsonb := coalesce(p_settings, '{}'::jsonb);
  v_cap int;
  k text;
begin
  perform public._require_host(r.id);
  select (value #>> '{}')::int into v_cap from public.app_config where key = 'max_participants_per_room';

  if jsonb_typeof(s) <> 'object' then
    raise exception using message = 'invalid_settings';
  end if;
  for k in select jsonb_object_keys(s) loop
    if k not in ('display_mode', 'send_results_to_participants', 'scoring_enabled', 'pass_on_wrong',
                 'penalty_enabled', 'penalty_seconds', 'max_participants') then
      raise exception using message = 'invalid_settings';
    end if;
  end loop;

  if s ? 'display_mode' and (s->>'display_mode') not in ('first_only', 'full_order') then
    raise exception using message = 'invalid_settings';
  end if;
  if exists (
    select 1 from unnest(array['send_results_to_participants', 'scoring_enabled', 'pass_on_wrong', 'penalty_enabled']) key
    where s ? key and jsonb_typeof(s->key) <> 'boolean'
  ) then
    raise exception using message = 'invalid_settings';
  end if;
  if s ? 'penalty_seconds' and (
       jsonb_typeof(s->'penalty_seconds') <> 'number'
       or (s->>'penalty_seconds')::numeric <> trunc((s->>'penalty_seconds')::numeric)
       or (s->>'penalty_seconds')::numeric not between 5 and 300) then
    raise exception using message = 'invalid_settings';
  end if;
  if s ? 'max_participants' and (
       jsonb_typeof(s->'max_participants') <> 'number'
       or (s->>'max_participants')::numeric <> trunc((s->>'max_participants')::numeric)
       or (s->>'max_participants')::numeric not between 1 and coalesce(v_cap, 50)) then
    raise exception using message = 'invalid_settings';
  end if;

  update public.rooms set
    display_mode = coalesce(s->>'display_mode', display_mode),
    send_results_to_participants = coalesce((s->>'send_results_to_participants')::boolean, send_results_to_participants),
    scoring_enabled = coalesce((s->>'scoring_enabled')::boolean, scoring_enabled),
    pass_on_wrong = coalesce((s->>'pass_on_wrong')::boolean, pass_on_wrong),
    penalty_enabled = coalesce((s->>'penalty_enabled')::boolean, penalty_enabled),
    penalty_seconds = coalesce((s->>'penalty_seconds')::int, penalty_seconds),
    max_participants = coalesce((s->>'max_participants')::int, max_participants)
  where id = r.id;

  perform public._bump(r.id);
  perform public._notify(r.id, 'settings');
end;
$$;

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._next_turn(uuid), public._participant_as_host(uuid) from public, anon, authenticated;

revoke all on function public.judge(bigint, boolean), public.adjust_score(uuid, int), public.clear_penalty(uuid),
  public.kick(uuid), public.update_settings(text, jsonb) from public, anon;
grant execute on function public.judge(bigint, boolean), public.adjust_score(uuid, int), public.clear_penalty(uuid),
  public.kick(uuid), public.update_settings(text, jsonb) to authenticated;

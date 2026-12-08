-- 온라인 부저: 라운드 전이, buzz, 조회 RPC

-- ── 내부 헬퍼 ────────────────────────────────────────────────
create or replace function public._current_round(p_room_id uuid)
returns public.rounds
language sql stable security definer set search_path = public, extensions
as $$
  select * from public.rounds where room_id = p_room_id order by number desc limit 1;
$$;

-- 참여자 전원에게 보내는 실시간 신호. 실제 전송은 realtime 마이그레이션에서 채운다.
create or replace function public._notify(p_room_id uuid, p_kind text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
begin
  null;
end;
$$;

create or replace function public._participant_for(p_room_id uuid)
returns public.participants
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  p public.participants;
begin
  select * into p from public.participants where room_id = p_room_id and uid = auth.uid();
  if not found then
    raise exception using message = 'not_participant';
  end if;
  if p.kicked then
    raise exception using message = 'kicked';
  end if;
  return p;
end;
$$;

create or replace function public._can_view_room(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (select 1 from public.rooms where id = p_room_id and host_uid = auth.uid())
      or exists (select 1 from public.room_displays where room_id = p_room_id and uid = auth.uid());
$$;

create or replace function public._remaining_ms(p_until timestamptz)
returns int
language sql stable
as $$
  select greatest(0, ceil(extract(epoch from (coalesce(p_until, now()) - now())) * 1000))::int;
$$;

-- 라운드의 부저 목록(순위, 첫 부저와의 차이 포함)
create or replace function public._ranked_buzzes(p_round_id uuid)
returns table (id bigint, participant_id uuid, name text, rank int, delta_ms int, result text)
language sql stable security definer set search_path = public, extensions
as $$
  select b.id,
         b.participant_id,
         p.name,
         (row_number() over w)::int as rank,
         round(extract(epoch from (b.pressed_at - first_value(b.pressed_at) over w)) * 1000)::int as delta_ms,
         b.result
  from public.buzzes b
  join public.participants p on p.id = b.participant_id
  where b.round_id = p_round_id
  window w as (order by b.pressed_at, b.id rows between unbounded preceding and current row)
  order by b.pressed_at, b.id;
$$;

create or replace function public._settings_json(r public.rooms)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object(
    'display_mode', r.display_mode,
    'send_results_to_participants', r.send_results_to_participants,
    'scoring_enabled', r.scoring_enabled,
    'pass_on_wrong', r.pass_on_wrong,
    'penalty_enabled', r.penalty_enabled,
    'penalty_seconds', r.penalty_seconds,
    'max_participants', r.max_participants
  );
$$;

-- ── 라운드 전이 (진행자) ─────────────────────────────────────
create or replace function public.open_round(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  rd public.rounds;
begin
  perform public._require_host(r.id);
  rd := public._current_round(r.id);
  if rd.status <> 'locked' then
    return;
  end if;
  update public.rounds set status = 'open', opened_at = now() where id = rd.id;
  perform public._bump(r.id);
  perform public._notify(r.id, 'round_opened');
end;
$$;

create or replace function public.close_round(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  rd public.rounds;
begin
  perform public._require_host(r.id);
  rd := public._current_round(r.id);
  if rd.status <> 'open' then
    return;
  end if;
  update public.rounds set status = 'closed', closed_at = now() where id = rd.id;
  perform public._bump(r.id);
  perform public._notify(r.id, 'round_closed');
end;
$$;

create or replace function public.next_round(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  rd public.rounds;
begin
  perform public._require_host(r.id);
  rd := public._current_round(r.id);
  insert into public.rounds (room_id, number) values (r.id, rd.number + 1);
  perform public._bump(r.id);
  perform public._notify(r.id, 'round_next');
end;
$$;

-- ── 부저 (참여자) ────────────────────────────────────────────
create or replace function public.buzz(p_round_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.rounds;
  r public.rooms;
  p public.participants;
  v_buzz_id bigint;
  v_rank int;
  v_delta int;
begin
  -- 같은 라운드의 부저 처리를 직렬화한다(순서와 차례 지정이 경합하지 않도록)
  select * into rd from public.rounds where id = p_round_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  select * into r from public.rooms where id = rd.room_id;
  p := public._participant_for(r.id);

  if rd.id <> (public._current_round(r.id)).id then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  if rd.status <> 'open' then
    return jsonb_build_object('ok', false, 'reason', 'not_open');
  end if;
  if exists (select 1 from public.buzzes where round_id = rd.id and participant_id = p.id) then
    return jsonb_build_object('ok', false, 'reason', 'already_buzzed');
  end if;
  if p.penalty_until is not null and p.penalty_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'penalty', 'penalty_remaining_ms', public._remaining_ms(p.penalty_until));
  end if;

  insert into public.buzzes (round_id, participant_id) values (rd.id, p.id) returning id into v_buzz_id;

  -- 차례가 비어 있으면 이 사람에게 준다.
  -- 오답 후 차례를 넘기지 않는 설정(pass_on_wrong=false)에서는 이미 판정이 있었다면 비워 둔다.
  if rd.current_turn_participant_id is null and rd.finished_at is null
     and (r.pass_on_wrong or not exists (select 1 from public.buzzes where round_id = rd.id and result is not null)) then
    update public.rounds set current_turn_participant_id = p.id where id = rd.id;
  end if;

  perform public._bump(r.id);

  if not r.send_results_to_participants then
    return jsonb_build_object('ok', true, 'rank', null, 'delta_ms', null);
  end if;
  select rb.rank, rb.delta_ms into v_rank, v_delta from public._ranked_buzzes(rd.id) rb where rb.id = v_buzz_id;
  return jsonb_build_object('ok', true, 'rank', v_rank, 'delta_ms', v_delta);
end;
$$;

-- ── 조회 ────────────────────────────────────────────────────
create or replace function public.get_room_view(p_code text, p_known_version int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  rd public.rounds;
begin
  if not public._can_view_room(r.id) then
    raise exception using message = 'not_host';
  end if;
  if p_known_version is not null and p_known_version = r.state_version then
    return jsonb_build_object('changed', false, 'version', r.state_version);
  end if;
  rd := public._current_round(r.id);

  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object('code', r.code, 'settings', public._settings_json(r)),
    'round', jsonb_build_object(
      'id', rd.id, 'number', rd.number, 'status', rd.status, 'opened_at', rd.opened_at,
      'current_turn_participant_id', rd.current_turn_participant_id,
      'winner_participant_id', rd.winner_participant_id, 'finished_at', rd.finished_at),
    'buzzes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'participant_id', b.participant_id, 'name', b.name,
        'rank', b.rank, 'delta_ms', b.delta_ms, 'result', b.result) order by b.rank)
      from public._ranked_buzzes(rd.id) b), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'penalty_remaining_ms', public._remaining_ms(p.penalty_until)) order by p.score desc, p.joined_at)
      from public.participants p where p.room_id = r.id and not p.kicked), '[]'::jsonb),
    'participant_count', (select count(*) from public.participants p where p.room_id = r.id and not p.kicked)
  );
end;
$$;

create or replace function public.get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.rooms := public._room_by_code(p_code);
  rd public.rounds;
  p public.participants;
  v_joined boolean;
  v_send boolean;
  v_my jsonb := null;
  v_results jsonb := null;
begin
  rd := public._current_round(r.id);
  select * into p from public.participants where room_id = r.id and uid = auth.uid();
  v_joined := found and not p.kicked;
  v_send := r.send_results_to_participants;

  if v_joined then
    select jsonb_build_object(
             'rank', case when v_send then b.rank end,
             'delta_ms', case when v_send then b.delta_ms end,
             'result', case when v_send then b.result end)
      into v_my
      from public._ranked_buzzes(rd.id) b where b.participant_id = p.id;
  end if;

  if v_send then
    v_results := jsonb_build_object(
      'winner_name', (select name from public.participants where id = rd.winner_participant_id),
      'buzzes', coalesce((
        select jsonb_agg(jsonb_build_object('name', b.name, 'rank', b.rank, 'result', b.result) order by b.rank)
        from public._ranked_buzzes(rd.id) b
        where r.display_mode = 'full_order' or b.rank = 1), '[]'::jsonb));
  end if;

  return jsonb_build_object(
    'joined', coalesce(v_joined, false),
    'kicked', coalesce(p.kicked, false),
    'participant', case when v_joined then jsonb_build_object('id', p.id, 'name', p.name, 'score', p.score) end,
    'settings', jsonb_build_object(
      'display_mode', r.display_mode,
      'send_results_to_participants', r.send_results_to_participants,
      'scoring_enabled', r.scoring_enabled),
    'round', jsonb_build_object('id', rd.id, 'number', rd.number, 'status', rd.status, 'finished', rd.finished_at is not null),
    'my_buzz', v_my,
    'is_my_turn', coalesce(v_send and v_joined and rd.current_turn_participant_id = p.id, false),
    'penalty_remaining_ms', case when v_joined then public._remaining_ms(p.penalty_until) else 0 end,
    'results', v_results
  );
end;
$$;

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._current_round(uuid), public._notify(uuid, text), public._participant_for(uuid),
  public._can_view_room(uuid), public._remaining_ms(timestamptz), public._ranked_buzzes(uuid),
  public._settings_json(public.rooms) from public, anon, authenticated;

revoke all on function public.open_round(text), public.close_round(text), public.next_round(text),
  public.buzz(uuid), public.get_room_view(text, int), public.get_my_view(text) from public, anon;
grant execute on function public.open_round(text), public.close_round(text), public.next_round(text),
  public.buzz(uuid), public.get_room_view(text, int), public.get_my_view(text) to authenticated;

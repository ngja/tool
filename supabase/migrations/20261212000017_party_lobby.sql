-- 열린 방 목록(로비)과 방 닫기.
-- 게임 페이지가 그 게임의 열린 방을 보여 주고(party_list_rooms, 로그인 없이도), 방장은 목록 공개를 끄거나 방을 닫는다(party_close_room).
-- "열린 방" = 닫히지 않았고 2시간 안에 활동이 있었던 방. 오래된 방은 지우지 않고 목록에서만 빠진다.
-- 닫힌 방은 방 코드로 찾는 모든 RPC(_party_room_by_code)와, 라운드 id 로 들어오는 제출(party_answers 트리거)·참가자 id 로 들어오는 내보내기에서 room_closed.

alter table public.party_rooms
  add column listed boolean not null default false,
  add column closed_at timestamptz,
  add column last_active_at timestamptz;

-- 이미 있던 방은 비공개(false)로 둔다: 코드를 아는 사람만 들어온다고 알고 연 방이 갑자기 목록에 뜨지 않게. 새 방부터 공개
update public.party_rooms r set last_active_at = greatest(
  r.created_at,
  coalesce((select max(rd.opened_at) from public.party_rounds rd where rd.room_id = r.id), r.created_at));
alter table public.party_rooms
  alter column last_active_at set default now(),
  alter column last_active_at set not null,
  alter column listed set default true;

create index party_rooms_lobby_idx on public.party_rooms (game, last_active_at desc) where closed_at is null;

-- 방 상태가 바뀔 때마다(참여·제출·문제·공개·설정·내보내기 …) 활동 시각도 갱신
create or replace function public._party_bump(p_room_id uuid)
returns void
language sql security definer set search_path = public, extensions
as $$
  update public.party_rooms set state_version = state_version + 1, last_active_at = now() where id = p_room_id;
$$;

-- 닫힌 방은 찾지 못한 것처럼 막되, 알려 줄 수 있게 room_closed
create or replace function public._party_room_by_code(p_code text)
returns public.party_rooms
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms;
begin
  select * into r from public.party_rooms
  where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if not found then
    raise exception using message = 'room_not_found';
  end if;
  if r.closed_at is not null then
    raise exception using message = 'room_closed';
  end if;
  return r;
end;
$$;

-- 라운드 id 로 들어오는 제출(party_submit_answer, party_submit_picks)은 방 코드를 거치지 않으므로 여기서 막는다
create or replace function public._party_answers_room_open()
returns trigger
language plpgsql set search_path = public, extensions
as $$
begin
  if exists (
    select 1 from public.party_rounds rd join public.party_rooms r on r.id = rd.room_id
    where rd.id = new.round_id and r.closed_at is not null
  ) then
    raise exception using message = 'room_closed';
  end if;
  return new;
end;
$$;

drop trigger if exists party_answers_room_open on public.party_answers;
create trigger party_answers_room_open
  before insert or update on public.party_answers
  for each row execute function public._party_answers_room_open();

create or replace function public.party_kick(p_participant_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.party_participants;
begin
  select * into p from public.party_participants where id = p_participant_id;
  if not found then
    raise exception using message = 'not_participant';
  end if;
  perform public._party_require_host(p.room_id);
  if (select closed_at from public.party_rooms where id = p.room_id) is not null then
    raise exception using message = 'room_closed';
  end if;
  update public.party_participants set kicked = true where id = p.id;
  perform public._party_bump(p.room_id);
  perform public._party_notify(p.room_id, 'kicked');
end;
$$;

-- 목록 공개 설정(p_listed)을 더한다. 인자가 바뀌므로 옛 함수를 지우고 다시 권한을 준다
drop function public.party_update_settings(text, boolean, int);
create function public.party_update_settings(p_code text, p_show_puzzle boolean default null, p_time_limit int default null, p_listed boolean default null)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  perform public._party_require_host(r.id);
  if p_time_limit is not null and p_time_limit not between 0 and 300 then
    raise exception using message = 'invalid_settings';
  end if;
  update public.party_rooms set
    show_puzzle = coalesce(p_show_puzzle, show_puzzle),
    time_limit = coalesce(p_time_limit, time_limit),
    listed = coalesce(p_listed, listed)
  where id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'settings');
end;
$$;

-- 방장만. 이미 닫혔으면 그대로 성공(두 화면에서 거의 동시에 눌러도 된다)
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
  if r.closed_at is not null then
    return;
  end if;
  update public.party_rooms set closed_at = now() where id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'closed');
end;
$$;

-- 게임 페이지의 열린 방 목록. 비밀·문제·답·이름은 넣지 않는다. 로그인 없이(anon) 부르면 mine 은 모두 false
create or replace function public.party_list_rooms(p_game text)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select coalesce(jsonb_agg(x.item order by x.mine desc, x.last_active_at desc), '[]'::jsonb)
  from (
    select
      coalesce(r.host_uid = auth.uid(), false) as mine,
      r.last_active_at,
      jsonb_build_object(
        'code', r.code,
        'participant_count', (select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked),
        'max_participants', r.max_participants,
        'round_number', rd.number,
        'playing', rd.id is not null and rd.revealed_at is null,
        'created_at', r.created_at,
        'last_active_at', r.last_active_at,
        'mine', coalesce(r.host_uid = auth.uid(), false),
        'listed', r.listed) as item
    from public.party_rooms r
    left join lateral (
      select * from public.party_rounds x where x.room_id = r.id order by x.number desc limit 1
    ) rd on true
    where r.game = p_game
      and r.closed_at is null
      and r.last_active_at > now() - interval '2 hours'
      and (r.listed or r.host_uid = auth.uid())
    order by coalesce(r.host_uid = auth.uid(), false) desc, r.last_active_at desc
    limit 30
  ) x;
$$;

-- 진행자·전광판: 0016 본문 + settings.listed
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
      'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit, 'max_participants', r.max_participants, 'listed', r.listed)),
    'round', public._party_round_view(rd, true, true),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'submitted', a.participant_id is not null,
        'in_round', rd.id is null or public._party_in_round(rd, p.id),
        'first_ms', case when a.participant_id is not null then floor(extract(epoch from (a.first_submitted_at - coalesce(rd.pick_at, rd.opened_at))) * 1000)::bigint end,
        'last_ms', case when a.participant_id is not null then floor(extract(epoch from (a.submitted_at - coalesce(rd.pick_at, rd.opened_at))) * 1000)::bigint end,
        'edits', coalesce(a.edits, 0),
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

revoke all on function public._party_answers_room_open() from public, anon, authenticated;
revoke all on function public.party_update_settings(text, boolean, int, boolean), public.party_close_room(text), public.party_list_rooms(text) from public, anon;
grant execute on function public.party_update_settings(text, boolean, int, boolean), public.party_close_room(text) to authenticated;
grant execute on function public.party_list_rooms(text) to anon, authenticated;

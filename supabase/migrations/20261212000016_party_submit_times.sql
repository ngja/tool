-- 진행자·전광판 제출 기록: 누가 문제(만국기·기억 포커는 고르기) 시작 몇 ms 뒤에 처음/마지막으로 냈는지, 몇 번 고쳤는지.
-- submitted_at 은 그대로 "마지막으로 낸 시각"이고, first_submitted_at·edits 는 트리거가 유지한다
-- (제출 RPC 세 곳의 upsert 를 다시 쓰지 않는다). 공개 전에도 시각만 보내고 답은 지금처럼 공개 뒤에만.

alter table public.party_answers
  add column first_submitted_at timestamptz,
  add column edits int not null default 0;
update public.party_answers set first_submitted_at = submitted_at where first_submitted_at is null;
alter table public.party_answers
  alter column first_submitted_at set default now(),
  alter column first_submitted_at set not null;

-- 다시 낼 때: 처음 시각은 그대로, 답이 바뀌었으면 고친 횟수 +1, 같은 답이면 마지막 시각도 그대로.
-- 공개(채점) UPDATE 는 value/picks 를 건드리지 않으므로 기록이 바뀌지 않는다.
create or replace function public._party_answers_keep_times()
returns trigger
language plpgsql set search_path = public, extensions
as $$
begin
  new.first_submitted_at := old.first_submitted_at;
  if new.value is distinct from old.value or new.picks is distinct from old.picks then
    new.edits := old.edits + 1;
  else
    new.submitted_at := old.submitted_at;
    new.edits := old.edits;
  end if;
  return new;
end;
$$;

drop trigger if exists party_answers_keep_times on public.party_answers;
create trigger party_answers_keep_times
  before update on public.party_answers
  for each row execute function public._party_answers_keep_times();

revoke all on function public._party_answers_keep_times() from public, anon, authenticated;

-- 진행자·전광판: 참가자마다 first_ms / last_ms / edits (0012 본문 + 세 필드)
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
      'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit, 'max_participants', r.max_participants)),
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

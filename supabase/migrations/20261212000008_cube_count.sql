-- 큐브 세기 온라인 방: 스키마, 권한, RPC, Realtime 신호
-- 부저와 같은 방식: 모든 읽기/쓰기는 security definer RPC 로만 하고, 테이블은 RLS(정책 없음)와 권한 회수로 막는다.
-- 부저 RPC 가 큐브 방 코드를 받아들이지 않도록 cube_ 테이블과 cube:{CODE} 채널을 따로 쓴다.
-- 부저의 _new_code, _require_uid, _remaining_ms 헬퍼는 그대로 다시 쓴다.

-- ── 테이블 ──────────────────────────────────────────────────
create table public.cube_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_uid uuid not null,
  -- 참여자 화면에도 회전하는 큐브를 보여줄지(false 면 공개 전까지 큐브 모양을 보내지 않는다)
  show_pile boolean not null default true,
  -- 문제마다 제한 시간(초). 0 이면 진행자가 공개할 때까지
  time_limit int not null default 30 check (time_limit between 0 and 300),
  max_participants int not null check (max_participants >= 1),
  state_version int not null default 0,
  created_at timestamptz not null default now()
);

create table public.cube_room_secrets (
  room_id uuid primary key references public.cube_rooms (id) on delete cascade,
  host_secret text not null,
  display_key text not null
);

create table public.cube_room_displays (
  room_id uuid not null references public.cube_rooms (id) on delete cascade,
  uid uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_id, uid)
);

create table public.cube_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.cube_rooms (id) on delete cascade,
  uid uuid not null,
  name text not null,
  score int not null default 0,
  kicked boolean not null default false,
  joined_at timestamptz not null default now(),
  constraint cube_participants_room_uid_key unique (room_id, uid),
  constraint cube_participants_room_name_key unique (room_id, name)
);

-- 문제 하나 = 라운드 하나. heights[z][x] 는 칸마다 쌓인 큐브 수, total 은 서버가 heights 로 계산한다
create table public.cube_rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.cube_rooms (id) on delete cascade,
  number int not null,
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  heights jsonb not null,
  total int not null check (total > 0),
  opened_at timestamptz not null default now(),
  deadline timestamptz,
  revealed_at timestamptz,
  unique (room_id, number)
);

create table public.cube_answers (
  round_id uuid not null references public.cube_rounds (id) on delete cascade,
  participant_id uuid not null references public.cube_participants (id) on delete cascade,
  value int not null check (value between 0 and 9999),
  correct boolean,
  submitted_at timestamptz not null default now(),
  primary key (round_id, participant_id)
);

create index cube_participants_room_idx on public.cube_participants (room_id);
create index cube_rounds_room_number_idx on public.cube_rounds (room_id, number desc);

-- ── 직접 접근 차단 ───────────────────────────────────────────
alter table public.cube_rooms enable row level security;
alter table public.cube_room_secrets enable row level security;
alter table public.cube_room_displays enable row level security;
alter table public.cube_participants enable row level security;
alter table public.cube_rounds enable row level security;
alter table public.cube_answers enable row level security;

revoke all on public.cube_rooms, public.cube_room_secrets, public.cube_room_displays,
  public.cube_participants, public.cube_rounds, public.cube_answers from anon, authenticated;

-- ── 내부 헬퍼 (외부 실행 불가) ───────────────────────────────
create or replace function public._cube_room_by_code(p_code text)
returns public.cube_rooms
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms;
begin
  select * into r from public.cube_rooms
  where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if not found then
    raise exception using message = 'room_not_found';
  end if;
  return r;
end;
$$;

create or replace function public._cube_is_host(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (select 1 from public.cube_rooms where id = p_room_id and host_uid = auth.uid());
$$;

create or replace function public._cube_require_host(p_room_id uuid)
returns void
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
  if not public._cube_is_host(p_room_id) then
    raise exception using message = 'not_host';
  end if;
end;
$$;

create or replace function public._cube_bump(p_room_id uuid)
returns void
language sql security definer set search_path = public, extensions
as $$
  update public.cube_rooms set state_version = state_version + 1 where id = p_room_id;
$$;

-- 현재(가장 최근) 라운드. 아직 문제를 낸 적이 없으면 모든 필드가 null 인 행
create or replace function public._cube_current_round(p_room_id uuid)
returns public.cube_rounds
language sql stable security definer set search_path = public, extensions
as $$
  select * from public.cube_rounds where room_id = p_room_id order by number desc limit 1;
$$;

create or replace function public._cube_participant_for(p_room_id uuid)
returns public.cube_participants
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  p public.cube_participants;
begin
  select * into p from public.cube_participants where room_id = p_room_id and uid = auth.uid();
  if not found then
    raise exception using message = 'not_participant';
  end if;
  if p.kicked then
    raise exception using message = 'kicked';
  end if;
  return p;
end;
$$;

-- 진행자 또는 등록된 전광판
create or replace function public._cube_can_view(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select public._cube_is_host(p_room_id)
      or exists (select 1 from public.cube_room_displays where room_id = p_room_id and uid = auth.uid());
$$;

-- 답을 더 받지 않는 라운드인지: 공개됐거나 마감 시각이 지났다
create or replace function public._cube_closed(rd public.cube_rounds)
returns boolean
language sql stable
as $$
  select rd.revealed_at is not null or (rd.deadline is not null and rd.deadline <= now());
$$;

-- heights 검사 후 큐브 수 합계. 1~8 x 1~8 직사각형, 칸마다 0~9 정수, 합계 1 이상
create or replace function public._cube_total(p_heights jsonb)
returns int
language plpgsql immutable
as $$
declare
  v_row jsonb;
  v_cell jsonb;
  v_width int := null;
  v_total int := 0;
  v_n numeric;
begin
  if p_heights is null or jsonb_typeof(p_heights) <> 'array'
     or jsonb_array_length(p_heights) not between 1 and 8 then
    raise exception using message = 'invalid_puzzle';
  end if;
  for v_row in select value from jsonb_array_elements(p_heights) loop
    if jsonb_typeof(v_row) <> 'array' then
      raise exception using message = 'invalid_puzzle';
    end if;
    if v_width is null then
      v_width := jsonb_array_length(v_row);
      if v_width not between 1 and 8 then
        raise exception using message = 'invalid_puzzle';
      end if;
    elsif jsonb_array_length(v_row) <> v_width then
      raise exception using message = 'invalid_puzzle';
    end if;
    for v_cell in select value from jsonb_array_elements(v_row) loop
      if jsonb_typeof(v_cell) <> 'number' then
        raise exception using message = 'invalid_puzzle';
      end if;
      v_n := (v_cell #>> '{}')::numeric;
      if v_n <> trunc(v_n) or v_n not between 0 and 9 then
        raise exception using message = 'invalid_puzzle';
      end if;
      v_total := v_total + v_n::int;
    end loop;
  end loop;
  if v_total < 1 then
    raise exception using message = 'invalid_puzzle';
  end if;
  return v_total;
end;
$$;

-- ── Realtime 신호 ───────────────────────────────────────────
-- 방 구성원 여부: 진행자, 등록된 전광판, 내보내지 않은 참여자
create or replace function public.is_cube_room_member(p_code text)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.cube_rooms r
    where r.code = upper(p_code)
      and (
        r.host_uid = auth.uid()
        or exists (select 1 from public.cube_room_displays d where d.room_id = r.id and d.uid = auth.uid())
        or exists (select 1 from public.cube_participants p where p.room_id = r.id and p.uid = auth.uid() and not p.kicked)
      )
  );
$$;

-- 상태 변경 신호. 정답·답·이름은 넣지 않는다(공개 범위는 조회 RPC 가 지킨다)
create or replace function public._cube_notify(p_room_id uuid, p_kind text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms;
  rd public.cube_rounds;
begin
  select * into r from public.cube_rooms where id = p_room_id;
  rd := public._cube_current_round(p_room_id);
  perform realtime.send(
    jsonb_build_object('kind', p_kind, 'round_id', rd.id, 'round_number', rd.number),
    'room_event',
    'cube:' || r.code,
    true
  );
end;
$$;

-- 비공개 채널 cube:{CODE} 는 방 구성원만 받을 수 있다
create policy "cube room members receive"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() like 'cube:%'
  and public.is_cube_room_member(split_part(realtime.topic(), ':', 2))
);

-- ── 방 / 진행자 / 전광판 ─────────────────────────────────────
create or replace function public.cube_create_room()
returns table (code text, host_secret text, display_key text)
language plpgsql security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := public._require_uid();
  v_room_id uuid;
  v_code text;
  v_host_secret text := encode(extensions.gen_random_bytes(24), 'hex');
  v_display_key text := encode(extensions.gen_random_bytes(24), 'hex');
  v_max int;
begin
  select (value #>> '{}')::int into v_max from public.app_config where key = 'max_participants_per_room';

  for attempt in 1..10 loop
    v_code := public._new_code();
    begin
      insert into public.cube_rooms (code, host_uid, max_participants)
      values (v_code, v_uid, coalesce(v_max, 50))
      returning id into v_room_id;
      exit;
    exception when unique_violation then
      if attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  insert into public.cube_room_secrets (room_id, host_secret, display_key) values (v_room_id, v_host_secret, v_display_key);
  return query select v_code, v_host_secret, v_display_key;
end;
$$;

create or replace function public.cube_claim_host(p_code text, p_secret text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.cube_rooms := public._cube_room_by_code(p_code);
begin
  if not exists (select 1 from public.cube_room_secrets s where s.room_id = r.id and s.host_secret = p_secret) then
    raise exception using message = 'invalid_secret';
  end if;
  update public.cube_rooms set host_uid = v_uid where id = r.id;
  perform public._cube_bump(r.id);
end;
$$;

create or replace function public.cube_get_host_links(p_code text)
returns table (host_secret text, display_key text)
language plpgsql stable security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
begin
  perform public._cube_require_host(r.id);
  return query select s.host_secret, s.display_key from public.cube_room_secrets s where s.room_id = r.id;
end;
$$;

create or replace function public.cube_register_display(p_code text, p_key text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.cube_rooms := public._cube_room_by_code(p_code);
begin
  if not exists (select 1 from public.cube_room_secrets s where s.room_id = r.id and s.display_key = p_key) then
    raise exception using message = 'invalid_key';
  end if;
  insert into public.cube_room_displays (room_id, uid) values (r.id, v_uid) on conflict do nothing;
end;
$$;

create or replace function public.cube_update_settings(p_code text, p_show_pile boolean default null, p_time_limit int default null)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
begin
  perform public._cube_require_host(r.id);
  if p_time_limit is not null and p_time_limit not between 0 and 300 then
    raise exception using message = 'invalid_settings';
  end if;
  update public.cube_rooms set
    show_pile = coalesce(p_show_pile, show_pile),
    time_limit = coalesce(p_time_limit, time_limit)
  where id = r.id;
  perform public._cube_bump(r.id);
  perform public._cube_notify(r.id, 'settings');
end;
$$;

-- ── 참여 ────────────────────────────────────────────────────
create or replace function public.cube_join_room(p_code text, p_name text)
returns table (participant_id uuid, name text)
language plpgsql security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := public._require_uid();
  r public.cube_rooms := public._cube_room_by_code(p_code);
  v_name text := btrim(coalesce(p_name, ''));
  existing public.cube_participants;
  v_id uuid;
  v_constraint text;
begin
  select * into existing from public.cube_participants p where p.room_id = r.id and p.uid = v_uid;
  if found then
    if existing.kicked then
      raise exception using message = 'kicked';
    end if;
    return query select existing.id, existing.name;
    return;
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 20 then
    raise exception using message = 'invalid_name';
  end if;

  if (select count(*) from public.cube_participants p where p.room_id = r.id and not p.kicked) >= r.max_participants then
    raise exception using message = 'room_full';
  end if;

  begin
    insert into public.cube_participants (room_id, uid, name) values (r.id, v_uid, v_name) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'cube_participants_room_name_key' then
      raise exception using message = 'name_taken';
    end if;
    raise;
  end;

  perform public._cube_bump(r.id);
  return query select v_id, v_name;
end;
$$;

-- ── 문제 진행 ───────────────────────────────────────────────
-- 진행자가 만든 큐브 더미로 새 문제를 낸다. 정답은 서버가 heights 로 직접 계산한다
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
  if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard') then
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

-- 답 제출(마감 전까지 몇 번이든 고칠 수 있다)
create or replace function public.cube_submit_answer(p_round_id uuid, p_value int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.cube_rounds;
  p public.cube_participants;
begin
  -- 공개(채점)와 겹치지 않도록 라운드 행을 공유 잠금한다
  select * into rd from public.cube_rounds where id = p_round_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  p := public._cube_participant_for(rd.room_id);

  if rd.id <> (public._cube_current_round(rd.room_id)).id then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  if public._cube_closed(rd) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if p_value is null or p_value not between 0 and 9999 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value');
  end if;

  insert into public.cube_answers (round_id, participant_id, value)
  values (rd.id, p.id, p_value)
  on conflict (round_id, participant_id) do update set value = excluded.value, submitted_at = now();

  perform public._cube_bump(rd.room_id);
  return jsonb_build_object('ok', true, 'value', p_value);
end;
$$;

-- 정답 공개와 채점. 진행자는 언제든, 다른 구성원은 마감 시각이 지난 뒤에만(진행자가 자리를 비워도 끝나도록)
create or replace function public.cube_reveal(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
  rd public.cube_rounds;
begin
  select * into rd from public.cube_rounds where room_id = r.id order by number desc limit 1 for update;
  if not found then
    return;
  end if;
  if not public._cube_is_host(r.id) then
    if not (rd.deadline is not null and rd.deadline <= now() and public.is_cube_room_member(r.code)) then
      raise exception using message = 'not_host';
    end if;
  end if;
  if rd.revealed_at is not null then
    return;
  end if;

  update public.cube_answers set correct = (value = rd.total) where round_id = rd.id;
  update public.cube_participants p set score = p.score + 1
    from public.cube_answers a
   where a.round_id = rd.id and a.participant_id = p.id and a.correct and not p.kicked;
  update public.cube_rounds set revealed_at = now() where id = rd.id;

  perform public._cube_bump(r.id);
  perform public._cube_notify(r.id, 'revealed');
end;
$$;

create or replace function public.cube_reset_scores(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
begin
  perform public._cube_require_host(r.id);
  update public.cube_participants set score = 0 where room_id = r.id;
  perform public._cube_bump(r.id);
  perform public._cube_notify(r.id, 'participant_updated');
end;
$$;

create or replace function public.cube_kick(p_participant_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  p public.cube_participants;
begin
  select * into p from public.cube_participants where id = p_participant_id;
  if not found then
    raise exception using message = 'not_participant';
  end if;
  perform public._cube_require_host(p.room_id);
  update public.cube_participants set kicked = true where id = p.id;
  perform public._cube_bump(p.room_id);
  perform public._cube_notify(p.room_id, 'kicked');
end;
$$;

-- ── 조회 ────────────────────────────────────────────────────
-- 라운드 공개 정보. 큐브 모양(heights)과 정답(total)은 넘겨받은 조건일 때만 넣는다
create or replace function public._cube_round_json(rd public.cube_rounds, p_with_heights boolean)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select case when rd.id is null then null else jsonb_build_object(
    'id', rd.id,
    'number', rd.number,
    'difficulty', rd.difficulty,
    'heights', case when p_with_heights or rd.revealed_at is not null then rd.heights end,
    'total', case when rd.revealed_at is not null then rd.total end,
    'remaining_ms', case when rd.deadline is not null then public._remaining_ms(rd.deadline) end,
    'revealed', rd.revealed_at is not null,
    'closed', public._cube_closed(rd)
  ) end;
$$;

-- 진행자·전광판: 누가 냈는지는 늘 보이고, 답 내용은 공개 뒤에만 보인다
create or replace function public.cube_get_room_view(p_code text, p_known_version int default null)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
  rd public.cube_rounds;
  v_revealed boolean;
begin
  if not public._cube_can_view(r.id) then
    raise exception using message = 'not_host';
  end if;
  if p_known_version is not null and p_known_version = r.state_version then
    return jsonb_build_object('changed', false, 'version', r.state_version);
  end if;
  rd := public._cube_current_round(r.id);
  v_revealed := rd.revealed_at is not null;

  return jsonb_build_object(
    'changed', true,
    'version', r.state_version,
    'room', jsonb_build_object(
      'code', r.code,
      'settings', jsonb_build_object('show_pile', r.show_pile, 'time_limit', r.time_limit, 'max_participants', r.max_participants)),
    'round', public._cube_round_json(rd, true),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'submitted', a.participant_id is not null,
        'answer', case when v_revealed then a.value end,
        'correct', case when v_revealed then a.correct end) order by p.score desc, p.joined_at)
      from public.cube_participants p
      left join public.cube_answers a on a.round_id = rd.id and a.participant_id = p.id
      where p.room_id = r.id and not p.kicked), '[]'::jsonb),
    'participant_count', (select count(*) from public.cube_participants p where p.room_id = r.id and not p.kicked),
    'submitted_count', (
      select count(*) from public.cube_answers a
      join public.cube_participants p on p.id = a.participant_id
      where a.round_id = rd.id and not p.kicked)
  );
end;
$$;

-- 참여자 본인 시점. show_pile 이 꺼져 있으면 공개 전까지 큐브 모양을 주지 않는다
create or replace function public.cube_get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.cube_rooms := public._cube_room_by_code(p_code);
  rd public.cube_rounds;
  p public.cube_participants;
  a public.cube_answers;
  v_joined boolean;
  v_revealed boolean;
begin
  rd := public._cube_current_round(r.id);
  v_revealed := rd.revealed_at is not null;
  select * into p from public.cube_participants where room_id = r.id and uid = auth.uid();
  v_joined := found and not p.kicked;
  if v_joined and rd.id is not null then
    select * into a from public.cube_answers where round_id = rd.id and participant_id = p.id;
  end if;

  return jsonb_build_object(
    'joined', coalesce(v_joined, false),
    'kicked', coalesce(p.kicked, false),
    'participant', case when v_joined then jsonb_build_object('id', p.id, 'name', p.name, 'score', p.score) end,
    'settings', jsonb_build_object('show_pile', r.show_pile, 'time_limit', r.time_limit),
    'round', case when v_joined then public._cube_round_json(rd, r.show_pile) end,
    'my_answer', case when a.round_id is not null then
      jsonb_build_object('value', a.value, 'correct', case when v_revealed then a.correct end) end,
    'participant_count', (select count(*) from public.cube_participants x where x.room_id = r.id and not x.kicked),
    'submitted_count', case when rd.id is null then 0 else (
      select count(*) from public.cube_answers x
      join public.cube_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked) end,
    'results', case when v_joined and v_revealed then coalesce((
      select jsonb_agg(jsonb_build_object('name', y.name, 'value', x.value, 'correct', x.correct)
                       order by x.correct desc, abs(x.value - rd.total), y.name)
      from public.cube_answers x
      join public.cube_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked), '[]'::jsonb) end,
    'standings', case when v_joined then coalesce((
      select jsonb_agg(jsonb_build_object('name', y.name, 'score', y.score) order by y.score desc, y.joined_at)
      from public.cube_participants y where y.room_id = r.id and not y.kicked), '[]'::jsonb) end
  );
end;
$$;

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._cube_room_by_code(text), public._cube_is_host(uuid), public._cube_require_host(uuid),
  public._cube_bump(uuid), public._cube_current_round(uuid), public._cube_participant_for(uuid),
  public._cube_can_view(uuid), public._cube_closed(public.cube_rounds), public._cube_total(jsonb),
  public._cube_notify(uuid, text), public._cube_round_json(public.cube_rounds, boolean)
  from public, anon, authenticated;

revoke all on function public.is_cube_room_member(text), public.cube_create_room(), public.cube_claim_host(text, text),
  public.cube_get_host_links(text), public.cube_register_display(text, text),
  public.cube_update_settings(text, boolean, int), public.cube_join_room(text, text),
  public.cube_open_round(text, text, jsonb), public.cube_submit_answer(uuid, int), public.cube_reveal(text),
  public.cube_reset_scores(text), public.cube_kick(uuid), public.cube_get_room_view(text, int),
  public.cube_get_my_view(text) from public, anon;
grant execute on function public.is_cube_room_member(text), public.cube_create_room(), public.cube_claim_host(text, text),
  public.cube_get_host_links(text), public.cube_register_display(text, text),
  public.cube_update_settings(text, boolean, int), public.cube_join_room(text, text),
  public.cube_open_round(text, text, jsonb), public.cube_submit_answer(uuid, int), public.cube_reveal(text),
  public.cube_reset_scores(text), public.cube_kick(uuid), public.cube_get_room_view(text, int),
  public.cube_get_my_view(text) to authenticated;

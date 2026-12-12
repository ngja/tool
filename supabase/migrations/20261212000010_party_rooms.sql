-- 함께하는 게임(큐브 세기, 네모세기 …) 공용 온라인 방
-- "문제를 보여주고 → 모두 숫자로 답을 내고 → 정답 공개 → 채점" 흐름을 게임과 무관하게 처리한다.
-- 게임마다 다른 것은 문제(puzzle jsonb)와 정답 계산(_party_answer)뿐이다. 정답은 늘 서버가 문제로 직접 계산한다.
-- 부저와 같은 방식: 모든 읽기/쓰기는 security definer RPC 로만 하고, 테이블은 RLS(정책 없음)와 권한 회수로 막는다.
-- 20261212000008 의 cube_* 는 이 테이블로 옮겨 가 더 쓰지 않는다.

-- ── 테이블 ──────────────────────────────────────────────────
create table public.party_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  game text not null check (game in ('cube', 'rect')),
  host_uid uuid not null,
  -- 참여자 화면에도 문제를 보여줄지(false 면 공개 전까지 문제를 보내지 않는다)
  show_puzzle boolean not null default true,
  -- 문제마다 제한 시간(초). 0 이면 진행자가 공개할 때까지
  time_limit int not null default 30 check (time_limit between 0 and 300),
  max_participants int not null check (max_participants >= 1),
  state_version int not null default 0,
  created_at timestamptz not null default now()
);

create table public.party_room_secrets (
  room_id uuid primary key references public.party_rooms (id) on delete cascade,
  host_secret text not null,
  display_key text not null
);

create table public.party_room_displays (
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  uid uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_id, uid)
);

create table public.party_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  uid uuid not null,
  name text not null,
  score int not null default 0,
  kicked boolean not null default false,
  joined_at timestamptz not null default now(),
  constraint party_participants_room_uid_key unique (room_id, uid),
  constraint party_participants_room_name_key unique (room_id, name)
);

create table public.party_rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.party_rooms (id) on delete cascade,
  number int not null,
  difficulty text not null check (difficulty ~ '^[a-z]{1,16}$'),
  puzzle jsonb not null,
  answer int not null check (answer >= 0),
  opened_at timestamptz not null default now(),
  deadline timestamptz,
  revealed_at timestamptz,
  unique (room_id, number)
);

create table public.party_answers (
  round_id uuid not null references public.party_rounds (id) on delete cascade,
  participant_id uuid not null references public.party_participants (id) on delete cascade,
  value int not null check (value between 0 and 9999),
  correct boolean,
  submitted_at timestamptz not null default now(),
  primary key (round_id, participant_id)
);

create index party_participants_room_idx on public.party_participants (room_id);
create index party_rounds_room_number_idx on public.party_rounds (room_id, number desc);

-- ── 직접 접근 차단 ───────────────────────────────────────────
alter table public.party_rooms enable row level security;
alter table public.party_room_secrets enable row level security;
alter table public.party_room_displays enable row level security;
alter table public.party_participants enable row level security;
alter table public.party_rounds enable row level security;
alter table public.party_answers enable row level security;

revoke all on public.party_rooms, public.party_room_secrets, public.party_room_displays,
  public.party_participants, public.party_rounds, public.party_answers from anon, authenticated;

-- ── 게임별 정답 계산 ─────────────────────────────────────────
-- 네모세기: grid 2~8 x 2~8, 칸마다 0~9 정수, target 1~9999. 합이 target 인 직사각형 수
create or replace function public._rect_count(p_puzzle jsonb)
returns int
language plpgsql immutable
as $$
declare
  v_grid jsonb := p_puzzle -> 'grid';
  v_target_raw jsonb := p_puzzle -> 'target';
  v_target numeric;
  v_rows int;
  v_cols int;
  g int[][];
  v_row jsonb;
  v_cell jsonb;
  v_n numeric;
  r int := 0;
  c int;
  col_sums int[];
  s int;
  v_count int := 0;
begin
  if jsonb_typeof(p_puzzle) is distinct from 'object' or jsonb_typeof(v_grid) is distinct from 'array'
     or jsonb_typeof(v_target_raw) is distinct from 'number' then
    raise exception using message = 'invalid_puzzle';
  end if;
  v_target := (v_target_raw #>> '{}')::numeric;
  if v_target <> trunc(v_target) or v_target not between 1 and 9999 then
    raise exception using message = 'invalid_puzzle';
  end if;
  v_rows := jsonb_array_length(v_grid);
  if v_rows not between 2 and 8 or jsonb_typeof(v_grid -> 0) <> 'array' then
    raise exception using message = 'invalid_puzzle';
  end if;
  v_cols := jsonb_array_length(v_grid -> 0);
  if v_cols not between 2 and 8 then
    raise exception using message = 'invalid_puzzle';
  end if;

  g := array_fill(0, array[v_rows, v_cols]);
  for v_row in select value from jsonb_array_elements(v_grid) loop
    r := r + 1;
    if jsonb_typeof(v_row) <> 'array' or jsonb_array_length(v_row) <> v_cols then
      raise exception using message = 'invalid_puzzle';
    end if;
    c := 0;
    for v_cell in select value from jsonb_array_elements(v_row) loop
      c := c + 1;
      if jsonb_typeof(v_cell) <> 'number' then
        raise exception using message = 'invalid_puzzle';
      end if;
      v_n := (v_cell #>> '{}')::numeric;
      if v_n <> trunc(v_n) or v_n not between 0 and 9 then
        raise exception using message = 'invalid_puzzle';
      end if;
      g[r][c] := v_n::int;
    end loop;
  end loop;

  for top in 1..v_rows loop
    col_sums := array_fill(0, array[v_cols]);
    for bottom in top..v_rows loop
      for cc in 1..v_cols loop
        col_sums[cc] := col_sums[cc] + g[bottom][cc];
      end loop;
      for lft in 1..v_cols loop
        s := 0;
        for rgt in lft..v_cols loop
          s := s + col_sums[rgt];
          if s = v_target then
            v_count := v_count + 1;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;
  return v_count;
end;
$$;

-- 게임과 난이도를 검사하고 문제의 정답을 계산한다. 큐브 세기는 20261212000008 의 _cube_total 을 쓴다
create or replace function public._party_answer(p_game text, p_difficulty text, p_puzzle jsonb)
returns int
language plpgsql immutable security definer set search_path = public, extensions
as $$
begin
  if p_game = 'cube' then
    if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard', 'expert')
       or jsonb_typeof(p_puzzle) is distinct from 'object' then
      raise exception using message = 'invalid_puzzle';
    end if;
    return public._cube_total(p_puzzle -> 'heights');
  elsif p_game = 'rect' then
    if p_difficulty is null or p_difficulty not in ('easy', 'normal', 'hard') then
      raise exception using message = 'invalid_puzzle';
    end if;
    return public._rect_count(p_puzzle);
  end if;
  raise exception using message = 'invalid_puzzle';
end;
$$;

-- ── 내부 헬퍼 (외부 실행 불가) ───────────────────────────────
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
  return r;
end;
$$;

create or replace function public._party_is_host(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (select 1 from public.party_rooms where id = p_room_id and host_uid = auth.uid());
$$;

create or replace function public._party_require_host(p_room_id uuid)
returns void
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
  if not public._party_is_host(p_room_id) then
    raise exception using message = 'not_host';
  end if;
end;
$$;

create or replace function public._party_bump(p_room_id uuid)
returns void
language sql security definer set search_path = public, extensions
as $$
  update public.party_rooms set state_version = state_version + 1 where id = p_room_id;
$$;

-- 현재(가장 최근) 라운드. 아직 문제를 낸 적이 없으면 모든 필드가 null 인 행
create or replace function public._party_current_round(p_room_id uuid)
returns public.party_rounds
language sql stable security definer set search_path = public, extensions
as $$
  select * from public.party_rounds where room_id = p_room_id order by number desc limit 1;
$$;

create or replace function public._party_participant_for(p_room_id uuid)
returns public.party_participants
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  p public.party_participants;
begin
  select * into p from public.party_participants where room_id = p_room_id and uid = auth.uid();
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
create or replace function public._party_can_view(p_room_id uuid)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select public._party_is_host(p_room_id)
      or exists (select 1 from public.party_room_displays where room_id = p_room_id and uid = auth.uid());
$$;

-- 답을 더 받지 않는 라운드인지: 공개됐거나 마감 시각이 지났다
create or replace function public._party_closed(rd public.party_rounds)
returns boolean
language sql stable
as $$
  select rd.revealed_at is not null or (rd.deadline is not null and rd.deadline <= now());
$$;

-- ── Realtime 신호 ───────────────────────────────────────────
create or replace function public.is_party_room_member(p_code text)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.party_rooms r
    where r.code = upper(p_code)
      and (
        r.host_uid = auth.uid()
        or exists (select 1 from public.party_room_displays d where d.room_id = r.id and d.uid = auth.uid())
        or exists (select 1 from public.party_participants p where p.room_id = r.id and p.uid = auth.uid() and not p.kicked)
      )
  );
$$;

-- 상태 변경 신호. 정답·답·이름은 넣지 않는다(공개 범위는 조회 RPC 가 지킨다)
create or replace function public._party_notify(p_room_id uuid, p_kind text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms;
  rd public.party_rounds;
begin
  select * into r from public.party_rooms where id = p_room_id;
  rd := public._party_current_round(p_room_id);
  perform realtime.send(
    jsonb_build_object('kind', p_kind, 'round_id', rd.id, 'round_number', rd.number),
    'room_event',
    'party:' || r.code,
    true
  );
end;
$$;

-- 비공개 채널 party:{CODE} 는 방 구성원만 받을 수 있다
create policy "party room members receive"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() like 'party:%'
  and public.is_party_room_member(split_part(realtime.topic(), ':', 2))
);

-- ── 방 / 진행자 / 전광판 ─────────────────────────────────────
create or replace function public.party_create_room(p_game text)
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
  if p_game is null or p_game not in ('cube', 'rect') then
    raise exception using message = 'invalid_game';
  end if;
  select (value #>> '{}')::int into v_max from public.app_config where key = 'max_participants_per_room';

  for attempt in 1..10 loop
    v_code := public._new_code();
    begin
      insert into public.party_rooms (code, game, host_uid, max_participants, time_limit)
      values (v_code, p_game, v_uid, coalesce(v_max, 50), case when p_game = 'rect' then 60 else 30 end)
      returning id into v_room_id;
      exit;
    exception when unique_violation then
      if attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  insert into public.party_room_secrets (room_id, host_secret, display_key) values (v_room_id, v_host_secret, v_display_key);
  return query select v_code, v_host_secret, v_display_key;
end;
$$;

create or replace function public.party_claim_host(p_code text, p_secret text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  if not exists (select 1 from public.party_room_secrets s where s.room_id = r.id and s.host_secret = p_secret) then
    raise exception using message = 'invalid_secret';
  end if;
  update public.party_rooms set host_uid = v_uid where id = r.id;
  perform public._party_bump(r.id);
end;
$$;

create or replace function public.party_get_host_links(p_code text)
returns table (host_secret text, display_key text)
language plpgsql stable security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  perform public._party_require_host(r.id);
  return query select s.host_secret, s.display_key from public.party_room_secrets s where s.room_id = r.id;
end;
$$;

create or replace function public.party_register_display(p_code text, p_key text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  if not exists (select 1 from public.party_room_secrets s where s.room_id = r.id and s.display_key = p_key) then
    raise exception using message = 'invalid_key';
  end if;
  insert into public.party_room_displays (room_id, uid) values (r.id, v_uid) on conflict do nothing;
end;
$$;

create or replace function public.party_update_settings(p_code text, p_show_puzzle boolean default null, p_time_limit int default null)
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
    time_limit = coalesce(p_time_limit, time_limit)
  where id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'settings');
end;
$$;

-- ── 참여 ────────────────────────────────────────────────────
create or replace function public.party_join_room(p_code text, p_name text)
returns table (participant_id uuid, name text)
language plpgsql security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := public._require_uid();
  r public.party_rooms := public._party_room_by_code(p_code);
  v_name text := btrim(coalesce(p_name, ''));
  existing public.party_participants;
  v_id uuid;
  v_constraint text;
begin
  select * into existing from public.party_participants p where p.room_id = r.id and p.uid = v_uid;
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

  if (select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked) >= r.max_participants then
    raise exception using message = 'room_full';
  end if;

  begin
    insert into public.party_participants (room_id, uid, name) values (r.id, v_uid, v_name) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'party_participants_room_name_key' then
      raise exception using message = 'name_taken';
    end if;
    raise;
  end;

  perform public._party_bump(r.id);
  return query select v_id, v_name;
end;
$$;

-- ── 문제 진행 ───────────────────────────────────────────────
-- 진행자가 만든 문제를 낸다. 정답은 서버가 문제로 직접 계산한다
create or replace function public.party_open_round(p_code text, p_difficulty text, p_puzzle jsonb)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  v_answer int;
begin
  perform public._party_require_host(r.id);
  v_answer := public._party_answer(r.game, p_difficulty, p_puzzle);
  rd := public._party_current_round(r.id);
  insert into public.party_rounds (room_id, number, difficulty, puzzle, answer, deadline)
  values (
    r.id,
    coalesce(rd.number, 0) + 1,
    p_difficulty,
    p_puzzle,
    v_answer,
    case when r.time_limit > 0 then now() + make_interval(secs => r.time_limit) end
  );
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'round_opened');
end;
$$;

-- 답 제출(마감 전까지 몇 번이든 고칠 수 있다)
create or replace function public.party_submit_answer(p_round_id uuid, p_value int)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  rd public.party_rounds;
  p public.party_participants;
begin
  -- 공개(채점)와 겹치지 않도록 라운드 행을 공유 잠금한다
  select * into rd from public.party_rounds where id = p_round_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  p := public._party_participant_for(rd.room_id);

  if rd.id <> (public._party_current_round(rd.room_id)).id then
    return jsonb_build_object('ok', false, 'reason', 'not_current_round');
  end if;
  if public._party_closed(rd) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if p_value is null or p_value not between 0 and 9999 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_value');
  end if;

  insert into public.party_answers (round_id, participant_id, value)
  values (rd.id, p.id, p_value)
  on conflict (round_id, participant_id) do update set value = excluded.value, submitted_at = now();

  perform public._party_bump(rd.room_id);
  return jsonb_build_object('ok', true, 'value', p_value);
end;
$$;

-- 정답 공개와 채점. 진행자는 언제든, 다른 구성원은 마감 시각이 지난 뒤에만(진행자가 자리를 비워도 끝나도록)
create or replace function public.party_reveal(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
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

  update public.party_answers set correct = (value = rd.answer) where round_id = rd.id;
  update public.party_participants p set score = p.score + 1
    from public.party_answers a
   where a.round_id = rd.id and a.participant_id = p.id and a.correct and not p.kicked;
  update public.party_rounds set revealed_at = now() where id = rd.id;

  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'revealed');
end;
$$;

create or replace function public.party_reset_scores(p_code text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
begin
  perform public._party_require_host(r.id);
  update public.party_participants set score = 0 where room_id = r.id;
  perform public._party_bump(r.id);
  perform public._party_notify(r.id, 'participant_updated');
end;
$$;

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
  update public.party_participants set kicked = true where id = p.id;
  perform public._party_bump(p.room_id);
  perform public._party_notify(p.room_id, 'kicked');
end;
$$;

-- ── 조회 ────────────────────────────────────────────────────
-- 라운드 공개 정보. 문제(puzzle)는 넘겨받은 조건일 때만, 정답(answer)은 공개 뒤에만 넣는다
create or replace function public._party_round_json(rd public.party_rounds, p_with_puzzle boolean)
returns jsonb
language sql stable security definer set search_path = public, extensions
as $$
  select case when rd.id is null then null else jsonb_build_object(
    'id', rd.id,
    'number', rd.number,
    'difficulty', rd.difficulty,
    'puzzle', case when p_with_puzzle or rd.revealed_at is not null then rd.puzzle end,
    'answer', case when rd.revealed_at is not null then rd.answer end,
    'remaining_ms', case when rd.deadline is not null then public._remaining_ms(rd.deadline) end,
    'revealed', rd.revealed_at is not null,
    'closed', public._party_closed(rd)
  ) end;
$$;

-- 진행자·전광판: 누가 냈는지는 늘 보이고, 답 내용은 공개 뒤에만 보인다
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
      'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit, 'max_participants', r.max_participants)),
    'round', public._party_round_json(rd, true),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'score', p.score,
        'submitted', a.participant_id is not null,
        'answer', case when v_revealed then a.value end,
        'correct', case when v_revealed then a.correct end) order by p.score desc, p.joined_at)
      from public.party_participants p
      left join public.party_answers a on a.round_id = rd.id and a.participant_id = p.id
      where p.room_id = r.id and not p.kicked), '[]'::jsonb),
    'participant_count', (select count(*) from public.party_participants p where p.room_id = r.id and not p.kicked),
    'submitted_count', (
      select count(*) from public.party_answers a
      join public.party_participants p on p.id = a.participant_id
      where a.round_id = rd.id and not p.kicked)
  );
end;
$$;

-- 참여자 본인 시점. show_puzzle 이 꺼져 있으면 공개 전까지 문제를 주지 않는다
create or replace function public.party_get_my_view(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.party_rooms := public._party_room_by_code(p_code);
  rd public.party_rounds;
  p public.party_participants;
  a public.party_answers;
  v_joined boolean;
  v_revealed boolean;
begin
  rd := public._party_current_round(r.id);
  v_revealed := rd.revealed_at is not null;
  select * into p from public.party_participants where room_id = r.id and uid = auth.uid();
  v_joined := found and not p.kicked;
  if v_joined and rd.id is not null then
    select * into a from public.party_answers where round_id = rd.id and participant_id = p.id;
  end if;

  return jsonb_build_object(
    'game', r.game,
    'joined', coalesce(v_joined, false),
    'kicked', coalesce(p.kicked, false),
    'participant', case when v_joined then jsonb_build_object('id', p.id, 'name', p.name, 'score', p.score) end,
    'settings', jsonb_build_object('show_puzzle', r.show_puzzle, 'time_limit', r.time_limit),
    'round', case when v_joined then public._party_round_json(rd, r.show_puzzle) end,
    'my_answer', case when a.round_id is not null then
      jsonb_build_object('value', a.value, 'correct', case when v_revealed then a.correct end) end,
    'participant_count', (select count(*) from public.party_participants x where x.room_id = r.id and not x.kicked),
    'submitted_count', case when rd.id is null then 0 else (
      select count(*) from public.party_answers x
      join public.party_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked) end,
    'results', case when v_joined and v_revealed then coalesce((
      select jsonb_agg(jsonb_build_object('name', y.name, 'value', x.value, 'correct', x.correct)
                       order by x.correct desc, abs(x.value - rd.answer), y.name)
      from public.party_answers x
      join public.party_participants y on y.id = x.participant_id
      where x.round_id = rd.id and not y.kicked), '[]'::jsonb) end,
    'standings', case when v_joined then coalesce((
      select jsonb_agg(jsonb_build_object('name', y.name, 'score', y.score) order by y.score desc, y.joined_at)
      from public.party_participants y where y.room_id = r.id and not y.kicked), '[]'::jsonb) end
  );
end;
$$;

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._rect_count(jsonb), public._party_answer(text, text, jsonb),
  public._party_room_by_code(text), public._party_is_host(uuid), public._party_require_host(uuid),
  public._party_bump(uuid), public._party_current_round(uuid), public._party_participant_for(uuid),
  public._party_can_view(uuid), public._party_closed(public.party_rounds), public._party_notify(uuid, text),
  public._party_round_json(public.party_rounds, boolean)
  from public, anon, authenticated;

revoke all on function public.is_party_room_member(text), public.party_create_room(text), public.party_claim_host(text, text),
  public.party_get_host_links(text), public.party_register_display(text, text),
  public.party_update_settings(text, boolean, int), public.party_join_room(text, text),
  public.party_open_round(text, text, jsonb), public.party_submit_answer(uuid, int), public.party_reveal(text),
  public.party_reset_scores(text), public.party_kick(uuid), public.party_get_room_view(text, int),
  public.party_get_my_view(text) from public, anon;
grant execute on function public.is_party_room_member(text), public.party_create_room(text), public.party_claim_host(text, text),
  public.party_get_host_links(text), public.party_register_display(text, text),
  public.party_update_settings(text, boolean, int), public.party_join_room(text, text),
  public.party_open_round(text, text, jsonb), public.party_submit_answer(uuid, int), public.party_reveal(text),
  public.party_reset_scores(text), public.party_kick(uuid), public.party_get_room_view(text, int),
  public.party_get_my_view(text) to authenticated;

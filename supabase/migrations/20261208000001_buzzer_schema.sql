-- 온라인 부저: 스키마, 권한, 방/참여 RPC
-- 모든 읽기/쓰기는 security definer RPC 로만 한다. 테이블 직접 접근은 RLS(정책 없음)와 권한 회수로 막는다.

create extension if not exists pgcrypto with schema extensions;

-- ── 운영 설정 ────────────────────────────────────────────────
create table public.app_config (
  key text primary key,
  value jsonb not null
);
insert into public.app_config (key, value) values ('max_participants_per_room', '50');

-- ── 테이블 ──────────────────────────────────────────────────
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_uid uuid not null,
  display_mode text not null default 'full_order' check (display_mode in ('first_only', 'full_order')),
  send_results_to_participants boolean not null default true,
  scoring_enabled boolean not null default true,
  pass_on_wrong boolean not null default true,
  penalty_enabled boolean not null default false,
  penalty_seconds int not null default 10 check (penalty_seconds between 5 and 300),
  max_participants int not null check (max_participants >= 1),
  state_version int not null default 0,
  created_at timestamptz not null default now()
);

create table public.room_secrets (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  host_secret text not null,
  display_key text not null
);

create table public.room_displays (
  room_id uuid not null references public.rooms (id) on delete cascade,
  uid uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_id, uid)
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  uid uuid not null,
  name text not null,
  score int not null default 0,
  penalty_until timestamptz,
  kicked boolean not null default false,
  joined_at timestamptz not null default now(),
  constraint participants_room_uid_key unique (room_id, uid),
  constraint participants_room_name_key unique (room_id, name)
);

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  number int not null,
  status text not null default 'locked' check (status in ('locked', 'open', 'closed')),
  opened_at timestamptz,
  closed_at timestamptz,
  current_turn_participant_id uuid references public.participants (id) on delete set null,
  winner_participant_id uuid references public.participants (id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (room_id, number)
);

create table public.buzzes (
  id bigserial primary key,
  round_id uuid not null references public.rounds (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  pressed_at timestamptz not null default clock_timestamp(),
  result text check (result in ('correct', 'wrong')),
  unique (round_id, participant_id)
);

create index buzzes_order_idx on public.buzzes (round_id, pressed_at, id);
create index rounds_room_number_idx on public.rounds (room_id, number desc);
create index participants_room_idx on public.participants (room_id);

-- ── 직접 접근 차단 ───────────────────────────────────────────
alter table public.app_config enable row level security;
alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;
alter table public.room_displays enable row level security;
alter table public.participants enable row level security;
alter table public.rounds enable row level security;
alter table public.buzzes enable row level security;

revoke all on public.app_config, public.rooms, public.room_secrets, public.room_displays,
  public.participants, public.rounds, public.buzzes from anon, authenticated;
revoke all on sequence public.buzzes_id_seq from anon, authenticated;

-- ── 내부 헬퍼 (외부 실행 불가) ───────────────────────────────
create or replace function public._room_by_code(p_code text)
returns public.rooms
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms
  where code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  if not found then
    raise exception using message = 'room_not_found';
  end if;
  return r;
end;
$$;

create or replace function public._require_host(p_room_id uuid)
returns void
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
  if not exists (select 1 from public.rooms where id = p_room_id and host_uid = auth.uid()) then
    raise exception using message = 'not_host';
  end if;
end;
$$;

create or replace function public._bump(p_room_id uuid)
returns void
language sql security definer set search_path = public, extensions
as $$
  update public.rooms set state_version = state_version + 1 where id = p_room_id;
$$;

create or replace function public._new_code()
returns text
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32자, 256 % 32 = 0 이라 균등 분포
  bytes bytea := extensions.gen_random_bytes(6);
  result text := '';
begin
  for i in 0..5 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % 32), 1);
  end loop;
  return result;
end;
$$;

create or replace function public._require_uid()
returns uuid
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
  if auth.uid() is null then
    raise exception using message = 'not_authenticated';
  end if;
  return auth.uid();
end;
$$;

-- ── 방 / 진행자 / 전광판 ─────────────────────────────────────
create or replace function public.create_room()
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
      insert into public.rooms (code, host_uid, max_participants)
      values (v_code, v_uid, coalesce(v_max, 50))
      returning id into v_room_id;
      exit;
    exception when unique_violation then
      if attempt = 10 then
        raise;
      end if;
    end;
  end loop;

  insert into public.room_secrets (room_id, host_secret, display_key) values (v_room_id, v_host_secret, v_display_key);
  insert into public.rounds (room_id, number) values (v_room_id, 1);

  return query select v_code, v_host_secret, v_display_key;
end;
$$;

create or replace function public.claim_host(p_code text, p_secret text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.rooms := public._room_by_code(p_code);
begin
  if not exists (select 1 from public.room_secrets s where s.room_id = r.id and s.host_secret = p_secret) then
    raise exception using message = 'invalid_secret';
  end if;
  update public.rooms set host_uid = v_uid where id = r.id;
  perform public._bump(r.id);
end;
$$;

create or replace function public.get_host_links(p_code text)
returns table (host_secret text, display_key text)
language plpgsql stable security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  r public.rooms := public._room_by_code(p_code);
begin
  perform public._require_host(r.id);
  return query select s.host_secret, s.display_key from public.room_secrets s where s.room_id = r.id;
end;
$$;

create or replace function public.register_display(p_code text, p_key text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := public._require_uid();
  r public.rooms := public._room_by_code(p_code);
begin
  if not exists (select 1 from public.room_secrets s where s.room_id = r.id and s.display_key = p_key) then
    raise exception using message = 'invalid_key';
  end if;
  insert into public.room_displays (room_id, uid) values (r.id, v_uid) on conflict do nothing;
end;
$$;

-- ── 참여 ────────────────────────────────────────────────────
create or replace function public.join_room(p_code text, p_name text)
returns table (participant_id uuid, name text)
language plpgsql security definer set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_uid uuid := public._require_uid();
  r public.rooms := public._room_by_code(p_code);
  v_name text := btrim(coalesce(p_name, ''));
  existing public.participants;
  v_id uuid;
  v_constraint text;
begin
  select * into existing from public.participants p where p.room_id = r.id and p.uid = v_uid;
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

  if (select count(*) from public.participants p where p.room_id = r.id and not p.kicked) >= r.max_participants then
    raise exception using message = 'room_full';
  end if;

  begin
    insert into public.participants (room_id, uid, name) values (r.id, v_uid, v_name) returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'participants_room_name_key' then
      raise exception using message = 'name_taken';
    end if;
    raise;
  end;

  perform public._bump(r.id);
  return query select v_id, v_name;
end;
$$;

-- ── 실행 권한 ────────────────────────────────────────────────
revoke all on function public._room_by_code(text), public._require_host(uuid), public._bump(uuid),
  public._new_code(), public._require_uid() from public, anon, authenticated;

revoke all on function public.create_room(), public.claim_host(text, text), public.get_host_links(text),
  public.register_display(text, text), public.join_room(text, text) from public, anon;
grant execute on function public.create_room(), public.claim_host(text, text), public.get_host_links(text),
  public.register_display(text, text), public.join_room(text, text) to authenticated;

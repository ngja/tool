-- 온라인 부저: Realtime 신호(비공개 Broadcast)와 채널 권한

-- 방 구성원 여부: 진행자, 등록된 전광판, 내보내지 않은 참여자
create or replace function public.is_room_member(p_code text)
returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select exists (
    select 1
    from public.rooms r
    where r.code = upper(p_code)
      and (
        r.host_uid = auth.uid()
        or exists (select 1 from public.room_displays d where d.room_id = r.id and d.uid = auth.uid())
        or exists (select 1 from public.participants p where p.room_id = r.id and p.uid = auth.uid() and not p.kicked)
      )
  );
$$;

revoke all on function public.is_room_member(text) from public, anon;
grant execute on function public.is_room_member(text) to authenticated;

-- 상태 변경 신호. 결과·순위·이름은 넣지 않는다(공개 범위는 get_my_view 가 지킨다).
create or replace function public._notify(p_room_id uuid, p_kind text)
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  r public.rooms;
  rd public.rounds;
begin
  select * into r from public.rooms where id = p_room_id;
  rd := public._current_round(p_room_id);
  perform realtime.send(
    jsonb_build_object('kind', p_kind, 'round_id', rd.id, 'round_number', rd.number, 'status', rd.status),
    'room_event',
    'room:' || r.code,
    true
  );
end;
$$;

revoke all on function public._notify(uuid, text) from public, anon, authenticated;

-- 비공개 채널 room:{CODE} 는 방 구성원만 받을 수 있다
create policy "buzzer room members receive"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() like 'room:%'
  and public.is_room_member(split_part(realtime.topic(), ':', 2))
);

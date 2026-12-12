-- 숨은 규칙 거래소: 순위에 바로 전 라운드 순위(prev_rank)를 함께 준다. 전광판이 ▲n / ▼n / - 로 순위 변동을 보여 준다.
-- 함수 본문은 0020 과 같고 순위 부분만 다르다.

create or replace function public._stock_board(r public.party_rooms, g public.stock_games)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions
as $$
declare
  v_all boolean := g.status = 'ended';
  v_stage int := public._stock_stage(g);
  v_hidden boolean[];
  v_any boolean;
  v_last int;
  v_hist jsonb;
  v_stats jsonb;
  v_stand jsonb;
  v_parts jsonb;
begin
  v_hidden := case when g.status = 'playing' then public._stock_hidden_arr(r.id, g.round) else array_fill(false, array[coalesce(cardinality(g.companies), 0)]) end;
  v_any := g.status = 'playing' and true = any(v_hidden);

  select coalesce(jsonb_agg(jsonb_build_object('round', sp.round, 'prices', public._stock_mask(sp.prices, r.id, sp.round, v_all)) order by sp.round), '[]'::jsonb)
  into v_hist
  from public.stock_prices sp where sp.room_id = r.id;

  -- 라운드 round 의 매매 현황은 round + 1 에 공개되므로 그 라운드의 가려짐을 따른다
  select coalesce(jsonb_agg(jsonb_build_object(
      'round', st.round,
      'buy', public._stock_mask(st.buy, r.id, st.round + 1, v_all),
      'sell', public._stock_mask(st.sell, r.id, st.round + 1, v_all),
      'hold', public._stock_mask(st.hold, r.id, st.round + 1, v_all)) order by st.round), '[]'::jsonb)
  into v_stats
  from public.stock_round_stats st where st.room_id = r.id;

  if g.status = 'lobby' then
    v_stand := '[]'::jsonb;
  else
    select max(round) into v_last from public.stock_assets where room_id = r.id;
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'rank', x.rk, 'prev_rank', x.prev_rk,
                                                 'assets', case when v_any then null else x.assets end)
             order by x.rk, x.joined_at), '[]'::jsonb)
    into v_stand
    from (
      select p.id, p.name, p.joined_at, coalesce(sa.assets, 100000) as assets,
             rank() over (order by coalesce(sa.assets, 100000) desc) as rk,
             -- 바로 전 정산의 순위(지금 남아 있는 참가자끼리). 정산이 두 번 이상 있어야 비교할 수 있다
             case when v_last > 1 then rank() over (order by coalesce(pa.assets, 100000) desc) end as prev_rk
      from public.party_participants p
      join public.stock_accounts a on a.participant_id = p.id
      left join public.stock_assets sa on sa.room_id = r.id and sa.round = v_last and sa.participant_id = p.id
      left join public.stock_assets pa on pa.room_id = r.id and pa.round = v_last - 1 and pa.participant_id = p.id
      where p.room_id = r.id and not p.kicked
    ) x;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.joined_at), '[]'::jsonb)
  into v_parts
  from public.party_participants p where p.room_id = r.id and not p.kicked;

  return jsonb_build_object(
    'status', g.status,
    'rounds', g.rounds,
    'round_secs', g.round_secs,
    'round', g.round,
    'remaining_ms', case when g.status = 'playing' then public._remaining_ms(g.deadline) end,
    'closed', g.status = 'playing' and g.deadline <= now(),
    'reveal_rounds', to_jsonb(coalesce(g.reveal_rounds, public._stock_reveal_rounds(g.rounds))),
    'stage', v_stage,
    'companies', to_jsonb(g.companies),
    'rule_texts', case when g.rule_texts is not null then g.rule_texts -> v_stage end,
    'history', v_hist,
    'stats', v_stats,
    'hidden', to_jsonb(v_hidden),
    'standings', v_stand,
    'participants', v_parts,
    'final', v_all);
end;
$$;

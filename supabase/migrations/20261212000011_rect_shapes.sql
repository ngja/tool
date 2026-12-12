-- 네모세기: 판이 직사각형만이 아니라 여러 모양으로 나온다.
-- grid 칸에 null(판 밖, 빈 곳)을 허용하고, 빈 곳이 들어간 직사각형은 세지 않는다.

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
  v_cells int := 0;
  col_sums int[];
  blocked boolean[];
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

  -- 빈 곳은 -1 로 둔다
  g := array_fill(0, array[v_rows, v_cols]);
  for v_row in select value from jsonb_array_elements(v_grid) loop
    r := r + 1;
    if jsonb_typeof(v_row) <> 'array' or jsonb_array_length(v_row) <> v_cols then
      raise exception using message = 'invalid_puzzle';
    end if;
    c := 0;
    for v_cell in select value from jsonb_array_elements(v_row) loop
      c := c + 1;
      if jsonb_typeof(v_cell) = 'null' then
        g[r][c] := -1;
        continue;
      end if;
      if jsonb_typeof(v_cell) <> 'number' then
        raise exception using message = 'invalid_puzzle';
      end if;
      v_n := (v_cell #>> '{}')::numeric;
      if v_n <> trunc(v_n) or v_n not between 0 and 9 then
        raise exception using message = 'invalid_puzzle';
      end if;
      g[r][c] := v_n::int;
      v_cells := v_cells + 1;
    end loop;
  end loop;
  if v_cells = 0 then
    raise exception using message = 'invalid_puzzle';
  end if;

  for top in 1..v_rows loop
    col_sums := array_fill(0, array[v_cols]);
    blocked := array_fill(false, array[v_cols]);
    for bottom in top..v_rows loop
      for cc in 1..v_cols loop
        if g[bottom][cc] < 0 then
          blocked[cc] := true;
        else
          col_sums[cc] := col_sums[cc] + g[bottom][cc];
        end if;
      end loop;
      for lft in 1..v_cols loop
        s := 0;
        for rgt in lft..v_cols loop
          exit when blocked[rgt];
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

revoke all on function public._rect_count(jsonb) from public, anon, authenticated;

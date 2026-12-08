begin;

create table if not exists public.legacy_meal_transactions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  created_at timestamptz not null,
  amount integer not null,
  description text not null check (length(btrim(description)) between 1 and 500),
  balance_after integer,
  source_kind text not null check (source_kind in ('excel', 'pdf', 'image')),
  imported_at timestamptz not null default now(),
  imported_by uuid not null
);

create unique index if not exists legacy_meal_transactions_dedupe_idx
  on public.legacy_meal_transactions (student_id, created_at, amount,
    (regexp_replace(normalize(btrim(description), NFKC), '[[:space:]]+', '', 'g')));
create index if not exists legacy_meal_transactions_page_idx
  on public.legacy_meal_transactions (student_id, created_at desc, id desc);

alter table public.legacy_meal_transactions enable row level security;
drop policy if exists legacy_meal_transactions_read on public.legacy_meal_transactions;
create policy legacy_meal_transactions_read on public.legacy_meal_transactions
  for select to authenticated using (auth.uid() is not null);
revoke all on public.legacy_meal_transactions from public, anon, authenticated;
grant select on public.legacy_meal_transactions to authenticated;

create or replace function public.import_legacy_meal_transactions(
  p_student_id uuid, p_source_kind text, p_rows jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_student_name text;
  v_count integer;
  v_inserted integer;
  v_row jsonb;
  v_index integer := 0;
  v_date timestamptz;
begin
  if v_actor is null then raise exception '請先登入管理員帳號'; end if;
  if p_source_kind is null or p_source_kind not in ('excel', 'pdf', 'image') then raise exception '檔案類型不正確'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception '缺少待匯入的明細'; end if;
  v_count := jsonb_array_length(p_rows);
  if v_count not between 1 and 500 then raise exception '每次請匯入 1 至 500 筆明細'; end if;

  select name into v_student_name from public.students where id = p_student_id;
  if not found then raise exception '找不到指定的學生'; end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_index := v_index + 1;
    if jsonb_typeof(v_row) is distinct from 'object'
      or coalesce(v_row->>'occurred_at', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\+08:00$'
      or jsonb_typeof(v_row->'amount') is distinct from 'number'
      or coalesce(v_row->>'amount', '') !~ '^-?[0-9]{1,10}$'
      or jsonb_typeof(v_row->'description') is distinct from 'string'
      or length(btrim(v_row->>'description')) not between 1 and 500
      or regexp_replace(normalize(v_row->>'description', NFKC), '[[:space:]]+', '', 'g') = ''
      or (v_row->>'balance_after' is not null and (jsonb_typeof(v_row->'balance_after') is distinct from 'number'
          or v_row->>'balance_after' !~ '^-?[0-9]{1,10}$')) then
      raise exception '第 % 筆日期、金額或明細格式不正確', v_index;
    end if;
    begin
      v_date := (v_row->>'occurred_at')::timestamptz;
      perform (v_row->>'amount')::integer, (v_row->>'balance_after')::integer;
    exception when data_exception then
      raise exception '第 % 筆日期或金額不正確', v_index;
    end;
    if to_char(v_date at time zone interval '+08:00', 'YYYY-MM-DD"T"HH24:MI:SS') || '+08:00' <> v_row->>'occurred_at'
      or v_date < timestamptz '1900-01-01 00:00:00+08' or (v_date at time zone 'Asia/Taipei')::date > (now() at time zone 'Asia/Taipei')::date then
      raise exception '第 % 筆不是有效的歷史日期', v_index;
    end if;
  end loop;

  insert into public.legacy_meal_transactions (student_id, created_at, amount, description, balance_after, source_kind, imported_by)
  select p_student_id, (row->>'occurred_at')::timestamptz, (row->>'amount')::integer,
    btrim(row->>'description'), (row->>'balance_after')::integer, p_source_kind, v_actor
  from jsonb_array_elements(p_rows) as rows(row)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    insert into public.operation_logs (actor_id, actor_name, action, target_type, target_id, target_name, student_id, student_name, metadata)
    values (v_actor, coalesce(auth.jwt()->>'email', '管理員'), 'legacy_meal_import', 'student', p_student_id,
      v_student_name, p_student_id, v_student_name,
      jsonb_build_object('source_kind', p_source_kind, 'imported', v_inserted, 'duplicates', v_count - v_inserted));
  end if;

  return jsonb_build_object('imported', v_inserted, 'duplicates', v_count - v_inserted);
end;
$$;

revoke all on function public.import_legacy_meal_transactions(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.import_legacy_meal_transactions(uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;

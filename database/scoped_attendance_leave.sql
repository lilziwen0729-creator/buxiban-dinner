begin;

alter table public.courses drop constraint if exists courses_course_category_check;
alter table public.courses add constraint courses_course_category_check
  check (course_category in ('primary_tutoring', 'primary_exam_study', 'primary_math', 'primary_english', 'primary_talent', 'junior'));

alter table public.attendance_logs
  add column if not exists leave_scope text check (leave_scope in ('course', 'all_day')),
  add column if not exists leave_source text;

create or replace function public.scheduled_leave_courses(p_student_id uuid, p_date date)
returns table (id uuid, name text, category text)
language sql stable set search_path = public
as $$
  select distinct c.id, c.name, c.course_category
  from public.student_courses sc
  join public.courses c on c.id = sc.course_id
  join public.students s on s.id = sc.student_id
  where sc.student_id = p_student_id
    and (sc.start_date is null or sc.start_date <= p_date)
    and c.is_active is not false and c.attendance_section is distinct from 'hidden'
    and case when c.course_category = 'primary_exam_study' then c.start_date = p_date
      else c.day_of_week = extract(isodow from p_date) and (c.start_date is null or c.start_date <= p_date)
        and case when coalesce(cardinality(s.attendance_schedule_days), 0) = 0 then true
          when s.attendance_schedule_mode = 'attend' then extract(isodow from p_date)::smallint = any(s.attendance_schedule_days)
          when s.attendance_schedule_mode = 'absent' then extract(isodow from p_date)::smallint <> all(s.attendance_schedule_days)
          else true end end;
$$;

create or replace function public.apply_scoped_attendance_leave(
  p_student_id uuid, p_date date, p_scope text, p_course_id uuid,
  p_source text, p_reason text, p_pre_leave boolean
) returns jsonb
language plpgsql set search_path = public
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Taipei';
  v_before_cutoff boolean := p_date > v_now::date or (p_date = v_now::date and v_now::time < time '13:00');
  v_student public.students%rowtype;
  v_courses uuid[];
  v_course_id uuid;
  v_order public.orders%rowtype;
  v_cancelled boolean := false;
  v_kept boolean := false;
  v_refunded boolean := false;
  v_amount numeric := 0;
  v_cancel_result jsonb;
  v_marked integer := 0;
begin
  if p_student_id is null or p_date is null or p_scope is null or p_source not in ('parent', 'admin') then
    raise exception '缺少請假資料';
  end if;
  select * into v_student from public.students where id = p_student_id for update;
  if not found or coalesce(v_student.enrollment_status, 'active') <> 'active' then
    raise exception '找不到在班學生';
  end if;

  if p_scope = 'meal_only' and not v_before_cutoff then
    raise exception '已到 13:00，不能取消今日訂餐';
  end if;

  if p_scope not in ('all_day', 'meal_only') then
    if p_scope not in ('course', 'primary_exam_study', 'primary_math', 'primary_english') then
      raise exception '請假類型不正確';
    end if;
    if exists (select 1 from public.leave_records where student_id = p_student_id and leave_date = p_date
      and metadata->>'course_id' is null) then
      raise exception '已登記全天請假，不需再登記單一課程';
    end if;
  end if;

  if p_scope <> 'meal_only' then
    select coalesce(array_agg(c.id order by c.id), '{}'::uuid[]) into v_courses
    from public.scheduled_leave_courses(p_student_id, p_date) c
    where p_scope = 'all_day' or (p_scope = 'course' and c.id = p_course_id) or c.category = p_scope;
    if p_scope = 'all_day' then
      v_courses := array_prepend(null::uuid, v_courses);
    elsif cardinality(v_courses) = 0 then
      raise exception '這位學生當天沒有這項課程';
    end if;

    foreach v_course_id in array v_courses loop
      -- Do not erase an actual check-in or replace an independent course absence.
      if exists (select 1 from public.attendance_logs where student_id = p_student_id and date = p_date
        and course_id is not distinct from v_course_id and status in ('arrived', 'homework_done', 'left')) then
        continue;
      end if;
      update public.attendance_logs set status = 'leave',
        leave_scope = case when p_scope = 'all_day' then 'all_day' else 'course' end,
        leave_source = p_source, arrival_time = null, homework_time = null, leave_time = null
      where student_id = p_student_id and date = p_date and course_id is not distinct from v_course_id
        and coalesce(status, 'pending') not in ('leave', 'arrived', 'homework_done', 'left');
      if not exists (select 1 from public.attendance_logs where student_id = p_student_id and date = p_date
        and course_id is not distinct from v_course_id) then
        insert into public.attendance_logs (student_id, date, course_id, status, leave_scope, leave_source)
        values (p_student_id, p_date, v_course_id, 'leave', case when p_scope = 'all_day' then 'all_day' else 'course' end, p_source);
      end if;
      v_marked := v_marked + 1;
    end loop;
    if p_scope <> 'all_day' and v_marked = 0 then
      raise exception '這項課程已到班，請聯絡補習班處理';
    end if;
  end if;

  if p_scope in ('all_day', 'meal_only') then
    select * into v_order from public.orders where student_id = p_student_id and order_date = p_date
      and cancelled is not true order by id limit 1 for update;
    if v_order.id is not null then
      if not v_before_cutoff or v_order.received is true then
        if p_scope = 'meal_only' then raise exception '今日已領餐，不能取消訂餐'; end if;
        v_kept := true;
      else
        v_amount := case when v_order.charged is true then public.order_refund_amount(v_order.id) else 0 end;
        if v_amount is null then raise exception '無法確認原扣款金額，請聯絡補習班處理'; end if;
        v_cancel_result := public.cancel_order_atomic(v_order.id, false, coalesce(v_order.charged, false), v_amount,
          case when p_scope = 'meal_only' then '家長取消今日訂餐' else '全天請假' end);
        v_cancelled := v_cancel_result->>'status' = 'cancelled';
        if not v_cancelled then raise exception '訂單狀態已變更，請重新確認'; end if;
        v_refunded := coalesce(v_order.charged, false);
      end if;
    end if;

    if p_scope = 'meal_only' and v_order.id is null and not exists (
      select 1 from public.orders where student_id = p_student_id and order_date = p_date
    ) then
      -- Also blocks a later fixed-meal generation when no order has been made yet.
      insert into public.meal_order_overrides (student_id, order_date, should_order)
      values (p_student_id, p_date, false)
      on conflict (student_id, order_date) do update set should_order = false, updated_at = now();
    elsif p_scope = 'all_day' then
      insert into public.leave_records as existing (
        leave_date, student_id, student_name, source, reason, cancelled_order,
        refunded, refund_amount, kept_order, metadata
      ) values (p_date, p_student_id, v_student.name, p_source, p_reason, v_cancelled,
        v_refunded, v_amount, v_kept, jsonb_build_object('scope', 'all_day', 'source',
          case when p_pre_leave then 'admin_pre_leave' else p_source end))
      on conflict (leave_date, student_id) do update set
        student_name = excluded.student_name, source = excluded.source, reason = coalesce(excluded.reason, existing.reason),
        cancelled_order = existing.cancelled_order or excluded.cancelled_order,
        refunded = existing.refunded or excluded.refunded,
        refund_amount = greatest(existing.refund_amount, excluded.refund_amount),
        kept_order = excluded.kept_order,
        metadata = case when existing.metadata ? 'course_ids'
          then excluded.metadata || jsonb_build_object('course_ids', existing.metadata->'course_ids') else excluded.metadata end;
    end if;
  end if;

  return jsonb_build_object('scope', p_scope, 'before_cutoff', v_before_cutoff, 'leave_date', p_date,
    'cancelled_order', v_cancelled, 'refunded', v_refunded, 'refund_amount', v_amount, 'kept_order', v_kept,
    'marked_courses', v_marked - case when p_scope = 'all_day' and v_marked > 0 then 1 else 0 end);
end;
$$;

create or replace function public.register_parent_scoped_leave(p_student_id uuid, p_scope text)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if p_scope is null or p_scope not in ('all_day', 'meal_only', 'primary_exam_study', 'primary_math', 'primary_english') then
    raise exception '請假類型不正確';
  end if;
  return public.apply_scoped_attendance_leave(p_student_id, (now() at time zone 'Asia/Taipei')::date,
    p_scope, null, 'parent', null, false);
end;
$$;

create or replace function public.get_parent_leave_options(p_student_id uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  with today as (select (now() at time zone 'Asia/Taipei')::date as date),
  day_leave as (
    select exists (select 1 from public.leave_records l, today t
      where l.student_id = p_student_id and l.leave_date = t.date and l.metadata->>'course_id' is null)
      or exists (select 1 from public.attendance_logs l, today t
        where l.student_id = p_student_id and l.date = t.date and l.course_id is null and l.status = 'leave') as absent
  )
  select jsonb_build_object('date', t.date, 'allDay', d.absent,
    'mealStopped', exists (select 1 from public.meal_order_overrides m where m.student_id = p_student_id
      and m.order_date = t.date and m.should_order is false)
      or exists (select 1 from public.orders o where o.student_id = p_student_id and o.order_date = t.date and o.cancelled is true),
    'courses', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'category', c.category,
      'absent', exists (select 1 from public.attendance_logs l where l.student_id = p_student_id
        and l.date = t.date and l.course_id = c.id and l.status = 'leave'),
      'attended', exists (select 1 from public.attendance_logs l where l.student_id = p_student_id
        and l.date = t.date and l.course_id = c.id and l.status in ('arrived', 'homework_done', 'left'))) order by c.name, c.id)
      from public.scheduled_leave_courses(p_student_id, t.date) c
      where c.category in ('primary_exam_study', 'primary_math', 'primary_english')), '[]'::jsonb))
  from today t cross join day_leave d;
$$;

create or replace function public.register_staff_attendance_leave(
  p_student_ids uuid[], p_from date, p_to date, p_course_id uuid default null, p_reason text default null, p_pre_leave boolean default false
) returns integer language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_date date;
  v_count integer := 0;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if auth.uid() is null then raise exception '請先登入管理員帳號'; end if;
  if p_from is null or p_to is null or p_from < v_today or p_to < p_from or p_to - p_from > 89
    or coalesce(cardinality(p_student_ids), 0) not between 1 and 500
    or (p_course_id is not null and (p_from <> v_today or p_to <> v_today)) then
    raise exception '請假日期或學生名單不正確';
  end if;
  for v_id in select distinct unnest(p_student_ids) order by 1 loop
    for v_date in select p_from + n from generate_series(0, p_to - p_from) n loop
      perform public.apply_scoped_attendance_leave(v_id, v_date, case when p_course_id is null then 'all_day' else 'course' end,
        p_course_id, 'admin', nullif(trim(p_reason), ''), p_pre_leave);
      v_count := v_count + 1;
    end loop;
  end loop;
  return v_count;
end;
$$;

create or replace function public.clear_staff_attendance_leave(p_student_id uuid, p_date date, p_course_id uuid default null)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_metadata jsonb;
begin
  if auth.uid() is null then raise exception '請先登入管理員帳號'; end if;
  perform 1 from public.students where id = p_student_id for update;
  if p_course_id is not null then
    delete from public.attendance_logs where student_id = p_student_id and date = p_date
      and course_id = p_course_id and status = 'leave' and leave_scope is distinct from 'all_day';
    delete from public.leave_records where student_id = p_student_id and leave_date = p_date
      and metadata->>'course_id' = p_course_id::text and not cancelled_order and not refunded;
  else
    select metadata into v_metadata from public.leave_records where student_id = p_student_id and leave_date = p_date
      and metadata->>'course_id' is null;
    delete from public.attendance_logs where student_id = p_student_id and date = p_date and status = 'leave'
      and (course_id is null or leave_scope = 'all_day' or (leave_scope is null and (v_metadata->'course_ids') ? course_id::text));
    delete from public.leave_records where student_id = p_student_id and leave_date = p_date and metadata->>'course_id' is null;
  end if;
end;
$$;

create or replace function public.reschedule_staff_pre_leave(p_record_id uuid, p_date date, p_reason text)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_leave public.leave_records%rowtype;
begin
  if auth.uid() is null then raise exception '請先登入管理員帳號'; end if;
  if p_date is null or p_date < (now() at time zone 'Asia/Taipei')::date then raise exception '預先請假不可早於今天'; end if;
  select * into v_leave from public.leave_records where id = p_record_id and metadata->>'source' = 'admin_pre_leave';
  if not found then raise exception '找不到這筆預先請假'; end if;
  perform 1 from public.students where id = v_leave.student_id for update;
  select * into v_leave from public.leave_records where id = p_record_id and metadata->>'source' = 'admin_pre_leave' for update;
  if not found then raise exception '這筆預先請假已變更，請重新整理'; end if;
  if v_leave.leave_date = p_date then
    update public.leave_records set reason = p_reason where id = p_record_id;
  else
    if exists (select 1 from public.leave_records where student_id = v_leave.student_id and leave_date = p_date
      and metadata->>'course_id' is null) then raise exception '新日期已有全天請假'; end if;
    perform public.clear_staff_attendance_leave(v_leave.student_id, v_leave.leave_date, null);
    perform public.apply_scoped_attendance_leave(v_leave.student_id, p_date, 'all_day', null, 'admin', p_reason, true);
  end if;
end;
$$;

revoke all on function public.scheduled_leave_courses(uuid, date),
  public.apply_scoped_attendance_leave(uuid, date, text, uuid, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.register_parent_scoped_leave(uuid, text), public.get_parent_leave_options(uuid) from public, anon, authenticated;
grant execute on function public.register_parent_scoped_leave(uuid, text), public.get_parent_leave_options(uuid) to service_role;
revoke all on function public.register_staff_attendance_leave(uuid[], date, date, uuid, text, boolean),
  public.clear_staff_attendance_leave(uuid, date, uuid), public.reschedule_staff_pre_leave(uuid, date, text) from public, anon;
grant execute on function public.register_staff_attendance_leave(uuid[], date, date, uuid, text, boolean),
  public.clear_staff_attendance_leave(uuid, date, uuid), public.reschedule_staff_pre_leave(uuid, date, text) to authenticated;

notify pgrst, 'reload schema';
commit;

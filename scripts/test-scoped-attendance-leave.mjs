import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const student = id(1), classmate = id(2), tutoring = id(10), exam = id(11), math = id(12), english = id(13), laterExam = id(14);
const today = "(now() at time zone 'Asia/Taipei')::date";
const date = `${today} + 1`;
const read = (file) => readFileSync(new URL(`../database/${file}`, import.meta.url), "utf8");
const value = async (sql, args = []) => (await db.query(sql, args)).rows[0]?.value;
const state = async () => (await db.query("select course_id,status,leave_scope from attendance_logs order by course_id nulls first")).rows;
const order = () => value("select to_jsonb(o) as value from orders o where student_id=$1", [student]);
const balance = () => value("select balance as value from students where id=$1", [student]);
const apply = (scope, day = date, who = student) => value(
  `select apply_scoped_attendance_leave($1, ${day}, $2, null, 'parent', null, false) as value`, [who, scope],
);
const addOrder = (day = date, { received = false, charged = false } = {}) => db.query(
  `insert into orders(id,student_id,order_date,meal_id,received,charged,charged_amount) values ($1,$2,${day},$3,$4,$5,100)`,
  [id(50), student, id(30), received, charged],
);

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql as $$ select '{"email":"admin@example.test"}'::jsonb $$;
    create table students(id uuid primary key, name text, grade text, balance integer, enrollment_status text, auto_order boolean, fixed_days_off text[]);
    create table menus(id uuid primary key, name text, price numeric, is_active boolean);
    create table orders(id uuid primary key default gen_random_uuid(),student_id uuid, meal_id uuid, order_date date,
      received boolean default false, charged boolean default false, ordered boolean default true, unique(student_id, order_date));
    create table transactions(id uuid primary key default gen_random_uuid(),student_id uuid,type text,amount integer,balance_after integer,
      description text,created_at timestamptz default now());
    create table attendance_logs(id uuid primary key default gen_random_uuid(), student_id uuid, date date, course_id uuid, status text,
      arrival_time timestamptz, homework_time timestamptz, leave_time timestamptz);
    create table leave_records(leave_date date,student_id uuid,student_name text,source text,reason text,cancelled_order boolean,
      refunded boolean,refund_amount numeric,kept_order boolean,metadata jsonb,unique(leave_date,student_id));
    alter table leave_records add column id uuid primary key default gen_random_uuid();
    create table courses (id uuid primary key, name text, course_category text, day_of_week integer, start_date date, is_active boolean default true,
      attendance_section text default 'auto');
    create table student_courses (student_id uuid, course_id uuid, start_date date);
    create table weekly_schedule(weekday text,menu_id uuid);
  `);
  for (const file of ["operation_logs.sql", "accounting_atomic.sql", "transaction_editing.sql", "meal_order_overrides.sql", "student_attendance_schedule.sql", "scoped_attendance_leave.sql", "scoped_attendance_leave.sql"]) await db.exec(read(file));
});
after(() => db.close());

beforeEach(async () => {
  await db.exec("truncate attendance_logs, transactions, orders, leave_records, meal_order_overrides, students, menus, courses, student_courses cascade");
  await db.query("select set_config('test.actor',$1,false)", [id(100)]);
  await db.query("insert into students(id,name,grade,balance,enrollment_status,auto_order,fixed_days_off) values ($1,'Test Student','小四',500,'active',true,null), ($2,'Classmate','小四',500,'active',false,null)", [student, classmate]);
  await db.query("insert into menus values ($1,'Meal',100,true)", [id(30)]);
  for (const [course, name, category, start] of [
    [tutoring, "全科安親", "primary_tutoring", "date '2026-01-01'"],
    [exam, "小四段考留班", "primary_exam_study", date],
    [math, "小四數學", "primary_math", "date '2026-01-01'"],
    [english, "小四美語", "primary_english", "date '2026-01-01'"],
    [laterExam, "下一場段考留班", "primary_exam_study", `${date} + 7`],
  ]) {
    await db.query(`insert into courses(id,name,course_category,day_of_week,start_date) values ($1,$2,$3,extract(isodow from ${date}),${start})`, [course,name,category]);
    await db.query("insert into student_courses values($1,$2,null)", [student,course]);
    if (course === tutoring) await db.query("insert into student_courses values($1,$2,null)", [classmate,course]);
  }
});

test("exam study appears only on its date and requires individual enrollment", async () => {
  const rows = await db.query(`select id from scheduled_leave_courses($1,${date})`, [student]);
  assert.deepEqual(new Set(rows.rows.map((row) => row.id)), new Set([tutoring, exam, math, english]));
  const nextWeek = await db.query(`select id from scheduled_leave_courses($1,${date} + 7)`, [student]);
  assert.deepEqual(new Set(nextWeek.rows.map((row) => row.id)), new Set([tutoring, laterExam, math, english]));
  await assert.rejects(apply("primary_exam_study", date, classmate), /沒有這項課程/);
});

test("the explicitly selected study roster works even on a student's usual day off", async () => {
  await db.query(`update students set attendance_schedule_mode='absent', attendance_schedule_days=array[extract(isodow from ${date})::smallint] where id=$1`, [student]);
  assert.deepEqual((await db.query(`select id from scheduled_leave_courses($1,${date})`, [student])).rows, [{ id: exam }]);
  await apply("primary_exam_study");
  assert.deepEqual(await state(), [{ course_id: exam, status: "leave", leave_scope: "course" }]);
});

test("course-only absences coexist; neither changes tutoring or the meal", async () => {
  await addOrder();
  await db.query(`insert into attendance_logs(student_id,date,course_id,status) values($1,${date},$2,'arrived')`, [student,tutoring]);
  await apply("primary_exam_study");
  await apply("primary_math");
  await apply("primary_english");
  await apply("primary_exam_study");
  assert.deepEqual(await state(), [
    { course_id: tutoring, status: "arrived", leave_scope: null },
    { course_id: exam, status: "leave", leave_scope: "course" },
    { course_id: math, status: "leave", leave_scope: "course" },
    { course_id: english, status: "leave", leave_scope: "course" },
  ]);
  assert.equal((await order()).cancelled, false);
  assert.equal(await value("select count(*)::int as value from leave_records"), 0);
  await db.query(`select clear_staff_attendance_leave($1,${date},$2)`, [student, exam]);
  assert.deepEqual((await state()).map((row) => row.course_id), [tutoring, math, english]);
});

test("all-day leave cancels unpaid meals and cancelling leave preserves earlier course leave", async () => {
  await addOrder();
  await apply("primary_exam_study");
  const result = await apply("all_day");
  assert.equal(result.cancelled_order, true);
  assert.equal(result.refunded, false);
  assert.equal(await value("select count(*)::int as value from leave_records where not kept_order"), 1);
  assert.deepEqual((await state()).map((row) => row.course_id), [null, tutoring, exam, math, english]);
  assert.equal((await order()).cancelled, true);
  await db.query(`select clear_staff_attendance_leave($1,${date},null)`, [student]);
  assert.deepEqual(await state(), [{ course_id: exam, status: "leave", leave_scope: "course" }]);
  assert.equal((await order()).cancelled, true);
});

test("meal-only cancellation is idempotent, refunds the original charge and leaves attendance alone", async () => {
  await addOrder(date, { charged: true });
  const result = await apply("meal_only");
  assert.equal(result.refund_amount, 100);
  assert.equal(result.refunded, true);
  assert.equal(await balance(), 600);
  assert.equal((await apply("meal_only")).refunded, false);
  assert.equal(await balance(), 600);
  assert.equal(await value("select count(*)::int as value from transactions where type='refund'"), 1);
  assert.equal(await value("select count(*)::int as value from leave_records"), 0);
  assert.deepEqual(await state(), []);
});

test("meal-only cancellation before generation records a stop without an attendance mark", async () => {
  const result = await apply("meal_only");
  assert.equal(result.refunded, false);
  assert.equal(await value("select should_order as value from meal_order_overrides"), false);
  assert.equal(await value("select count(*)::int as value from leave_records"), 0);
  assert.deepEqual(await state(), []);
});

test("all-day leave can be registered when meal cancellation is closed; collected meals are never refunded", async () => {
  const past = `${today} - 1`;
  await addOrder(past);
  await assert.rejects(apply("meal_only", past), /已到 13:00/);
  assert.equal((await apply("all_day", past)).kept_order, true);
  assert.equal((await order()).cancelled, false);
  await db.exec("truncate orders");
  await addOrder(date, { received: true, charged: true });
  await assert.rejects(apply("meal_only"), /已領餐/);
  assert.equal((await apply("all_day")).kept_order, true);
  assert.equal((await order()).cancelled, false);
  assert.equal(await balance(), 500);
});

test("a missing charge amount rolls back an all-day registration instead of inventing a refund", async () => {
  await addOrder(date, { charged: true });
  await db.exec("update orders set charged_amount = null");
  await assert.rejects(apply("all_day"), /無法確認原扣款金額/);
  assert.deepEqual(await state(), []);
  assert.equal(await value("select count(*)::int as value from leave_records"), 0);
  assert.equal((await order()).cancelled, false);
});

test("switching to all-day leave preserves a real check-in and a previous course absence", async () => {
  await db.query(`insert into attendance_logs(student_id,date,course_id,status) values($1,${date},$2,'arrived')`, [student, tutoring]);
  await apply("primary_exam_study");
  await apply("all_day");
  assert.equal((await state()).find((row) => row.course_id === tutoring).status, "arrived");
  assert.equal((await state()).find((row) => row.course_id === exam).leave_scope, "course");
});

test("moving office pre-leave retains the individually excused lesson", async () => {
  await apply("primary_exam_study");
  await db.query(`select register_staff_attendance_leave(array[$1::uuid],${date},${date},null,'旅行',true)`, [student]);
  const record = await value("select id as value from leave_records where student_id=$1", [student]);
  await db.query(`select reschedule_staff_pre_leave($1,${date} + 7,'改期')`, [record]);
  const original = await db.query(`select course_id,leave_scope from attendance_logs where date=${date}`);
  assert.deepEqual(original.rows, [{ course_id: exam, leave_scope: "course" }]);
  const moved = await db.query(`select course_id from attendance_logs where date=${date} + 7 and leave_scope='all_day'`);
  assert.deepEqual(new Set(moved.rows.map((row) => row.course_id)), new Set([null, tutoring, math, english, laterExam]));
});

test("the parent options include only the student's enrolled courses for today", async () => {
  await db.exec(`update courses set day_of_week=extract(isodow from ${today}), start_date=${today} where course_category <> 'primary_exam_study'`);
  await db.query(`update courses set start_date=${today} where id=$1`, [exam]);
  const options = (who) => value("select get_parent_leave_options($1) as value", [who]);
  assert.deepEqual(new Set((await options(student)).courses.map((course) => course.category)), new Set(["primary_exam_study", "primary_math", "primary_english"]));
  assert.deepEqual((await options(classmate)).courses, []);
  await db.query("select register_parent_scoped_leave($1,'primary_exam_study')", [student]);
  assert.equal((await options(student)).courses.find((course) => course.id === exam).absent, true);
  assert.equal((await options(student)).allDay, false);
});

test("parent RPCs are server-only; office RPCs require an authenticated account", async () => {
  assert.equal(await value("select has_function_privilege('service_role','register_parent_scoped_leave(uuid,text)','execute') as value"), true);
  assert.equal(await value("select has_function_privilege('anon','register_parent_scoped_leave(uuid,text)','execute') as value"), false);
  assert.equal(await value("select has_function_privilege('authenticated','get_parent_leave_options(uuid)','execute') as value"), false);
  assert.equal(await value("select has_function_privilege('anon','clear_staff_attendance_leave(uuid,date,uuid)','execute') as value"), false);
  await db.query("select set_config('test.actor','',false)");
  await assert.rejects(db.query(`select register_staff_attendance_leave(array[$1::uuid],${date},${date})`, [student]), /請先登入/);
});

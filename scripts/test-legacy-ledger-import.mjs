import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const ids = [1, 2, 3].map((number) => `00000000-0000-0000-0000-${String(number).padStart(12, "0")}`);
const [student, otherStudent, actor] = ids;
const load = (name) => readFileSync(new URL(`../database/${name}.sql`, import.meta.url), "utf8");
const read = async (sql, args) => (await db.query(sql, args)).rows;
const receipt = { occurred_at: "2025-10-17T21:09:09+08:00", amount: -85, description: "訂餐付款(晚餐)", balance_after: null };
const importRows = async (rows, who = student, kind = "image") =>
  (await read("select public.import_legacy_meal_transactions($1,$2,$3) as result", [who, kind, JSON.stringify(rows)]))[0].result;

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.actor', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql as $$ select '{"email":"staff@example.test"}'::jsonb $$;
    create table public.students (id uuid primary key, name text, balance integer);
    create table public.transactions (student_id uuid, amount integer);
  `);
  await db.exec(load("operation_logs"));
  await db.exec(load("legacy_meal_transactions"));
  await db.exec(load("legacy_meal_transactions"));
});
after(() => db.close());

beforeEach(async () => {
  await db.exec("reset role; truncate legacy_meal_transactions,students,transactions,operation_logs;");
  await db.query("insert into students values ($1,'Student A',1000),($2,'Student B',500)", [student, otherStudent]);
  await db.query("insert into transactions values ($1,1000)", [student]);
  await db.query("select set_config('test.actor',$1,false)", [actor]);
});

test("import archives amounts and the original timestamp without changing wallet or existing live entries", async () => {
  assert.deepEqual(await importRows([receipt, { ...receipt, amount: 835, description: "儲值", balance_after: 835 }]), { imported: 2, duplicates: 0 });
  assert.deepEqual(await read("select amount, balance_after, to_char(created_at at time zone 'Asia/Taipei','HH24:MI:SS') as time from legacy_meal_transactions order by amount"), [
    { amount: -85, balance_after: null, time: "21:09:09" }, { amount: 835, balance_after: 835, time: "21:09:09" },
  ]);
  assert.deepEqual(await read("select balance from students where id=$1", [student]), [{ balance: 1000 }]);
  assert.deepEqual(await read("select amount from transactions where student_id=$1", [student]), [{ amount: 1000 }]);
  assert.deepEqual(await read("select action, actor_id from operation_logs"), [{ action: "legacy_meal_import", actor_id: actor }]);
});

test("duplicate receipt rows are skipped across files but are independent for different students", async () => {
  assert.deepEqual(await importRows([receipt, receipt]), { imported: 1, duplicates: 1 });
  assert.deepEqual(await importRows([{ ...receipt, description: "訂餐付款 （晚餐）" }], student, "excel"), { imported: 0, duplicates: 1 });
  assert.deepEqual(await importRows([receipt], otherStudent, "pdf"), { imported: 1, duplicates: 0 });
  assert.equal((await read("select * from legacy_meal_transactions")).length, 2);
});

test("a malformed row rejects the entire import, and no financial changes happen", async () => {
  await assert.rejects(importRows([receipt, { ...receipt, occurred_at: "2025-02-30T15:00:00+08:00" }]), /第 2 筆/);
  await assert.rejects(importRows([{ ...receipt, amount: -12.5 }]), /第 1 筆/);
  await assert.rejects(importRows([{ ...receipt, occurred_at: "2025-05-01T24:00:00+08:00" }]), /歷史日期/);
  await assert.rejects(importRows([receipt], actor), /找不到指定的學生/);
  assert.deepEqual(await read("select * from legacy_meal_transactions"), []);
  assert.deepEqual(await read("select * from operation_logs"), []);
});

test("public visitors cannot write or read archives; administrators can only import through the procedure", async () => {
  await db.exec("set role anon");
  await assert.rejects(importRows([receipt]), /permission denied/);
  await assert.rejects(read("select * from legacy_meal_transactions"), /permission denied/);
  await db.exec("set role authenticated");
  assert.deepEqual(await importRows([receipt]), { imported: 1, duplicates: 0 });
  assert.equal((await read("select amount from legacy_meal_transactions")).length, 1);
  await assert.rejects(read("delete from legacy_meal_transactions"), /permission denied/);
  await db.query("select set_config('test.actor','',false)");
  await assert.rejects(importRows([receipt]), /請先登入/);
  assert.deepEqual(await read("select amount from legacy_meal_transactions"), []);
});

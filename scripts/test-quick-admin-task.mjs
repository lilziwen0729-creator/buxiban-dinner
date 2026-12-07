import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/lib/quickAdminTask.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { parseQuickAdminTask, validQuickTaskDate, validQuickTaskTime } = await import(`data:text/javascript,${encodeURIComponent(compiled)}`);

const today = "2026-12-07";
const now = "14:05";
const parse = (input) => parseQuickAdminTask(input, today, now);

test("parses the quick-add example as today's 15:00 task", () => {
  assert.deepEqual(parse("下午3.叫點心"), { date: today, time: "15:00", title: "叫點心" });
  assert.deepEqual(parse("下午３．叫點心（３份）"), { date: today, time: "15:00", title: "叫點心（３份）" });
  assert.deepEqual(parse("下午3：叫點心"), { date: today, time: "15:00", title: "叫點心" });
});

test("reads conversational times, numeric times and a following date", () => {
  assert.deepEqual(parse("提醒我明天下午三點半 叫點心"), { date: "2026-12-08", time: "15:30", title: "叫點心" });
  assert.deepEqual(parse("下午3.30後天 叫點心"), { date: "2026-12-09", time: "15:30", title: "叫點心" });
  assert.deepEqual(parse("17:05 收費"), { date: today, time: "17:05", title: "收費" });
  assert.equal(parse("早上八點十五分 印考卷").time, "08:15");
  assert.equal(parse("中午12點訂便當").time, "12:00");
  assert.equal(parse("凌晨12點檢查").time, "00:00");
  assert.equal(parse("下午三點 2號教室叫點心").title, "2號教室叫點心");
});

test("accepts a time after the task and leaves embedded quantities alone", () => {
  assert.deepEqual(parse("叫點心，下午3點"), { date: today, time: "15:00", title: "叫點心" });
  assert.deepEqual(parse("印考卷 17:30"), { date: today, time: "17:30", title: "印考卷" });
  assert.deepEqual(parse("印考卷，17:30"), { date: today, time: "17:30", title: "印考卷" });
  assert.deepEqual(parse("明天 叫點心下午3點"), { date: "2026-12-08", time: "15:00", title: "叫點心" });
  assert.deepEqual(parse("點心共 3 份"), { date: today, time: now, title: "點心共 3 份" });
  assert.equal(parse("印下午3點測驗的考卷").title, "印下午3點測驗的考卷");
});

test("reads named weekdays and explicit calendar dates through a year change", () => {
  assert.deepEqual(parse("週三15:00叫點心"), { date: "2026-12-09", time: "15:00", title: "叫點心" });
  assert.equal(parse("下週六下午三點叫點心").date, "2026-12-19");
  assert.equal(parse("2026-12-10 16:20 補文件").date, "2026-12-10");
  assert.equal(parse("1/3 上午9點開會").date, "2027-01-03");
  assert.equal(parseQuickAdminTask("明天叫點心", "2026-12-31", now).date, "2027-01-01");
});

test("keeps unstructured task wording and leaves invalid schedule values for correction", () => {
  assert.deepEqual(parse(" 叫 3 份點心 "), { date: today, time: now, title: "叫 3 份點心" });
  assert.equal(parse("明天的考卷先印").title, "明天的考卷先印");
  assert.equal(parse("2026-02-30 下午3點叫點心").date, "");
  assert.equal(parse("25:00 叫點心").time, "");
  assert.equal(parse("下午3:99 叫點心").time, "");
  assert.equal(parse("明天15:30").title, "");
  assert.equal(validQuickTaskDate("2024-02-29"), true);
  assert.equal(validQuickTaskDate("2026-02-29"), false);
  assert.equal(validQuickTaskTime("23:59"), true);
  assert.equal(validQuickTaskTime("24:00"), false);
});

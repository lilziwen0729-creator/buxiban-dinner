import assert from "node:assert/strict";
import test from "node:test";
import { isCourseScheduledOnDate } from "../src/lib/courseCategory.ts";
import {
  examStudyCalendar, examStudyDatesForWeekdays, examStudyWeekday, planExamStudyDates,
  planExamStudyRoster, shiftExamStudyMonth, sortExamStudyDates,
} from "../src/lib/examStudySchedule.ts";

test("weekly selections expand to exact dates without including the other weekdays", () => {
  assert.deepEqual(examStudyDatesForWeekdays("2026-12-07", "2026-12-17", [3, 5, 5]), ["2026-12-09", "2026-12-11", "2026-12-16"]);
  assert.deepEqual(examStudyDatesForWeekdays("2026-12-31", "2027-01-04", [7, 1]), ["2027-01-03", "2027-01-04"]);
  assert.throws(() => examStudyDatesForWeekdays("2026-02-30", "2026-03-04", [1]), /日期/);
  assert.throws(() => examStudyDatesForWeekdays("2026-12-07", "2026-12-12", []), /星期/);
});

test("the calendar starts on Monday and accepts end-of-month and leap dates", () => {
  assert.equal(shiftExamStudyMonth("2026-12", 1), "2027-01");
  assert.equal(shiftExamStudyMonth("2027-01", -1), "2026-12");
  assert.equal(examStudyCalendar("2026-12")[0], null);
  assert.equal(examStudyCalendar("2026-12")[1], "2026-12-01");
  assert.equal(examStudyCalendar("2028-02").filter(Boolean).at(-1), "2028-02-29");
  assert.equal(examStudyCalendar("2028-02").length, 42);
});

test("adding ranges and individual dates is idempotent, and skips already scheduled sessions", () => {
  const requested = ["2026-12-14", "2026-12-07", "2026-12-07", "2026-12-09"];
  assert.deepEqual(sortExamStudyDates(requested), ["2026-12-07", "2026-12-09", "2026-12-14"]);
  const existing = [
    { id: "a", start_date: "2026-12-07", start_time: "18:00:00" },
    { id: "b", start_date: "2026-12-09", start_time: "17:00:00" },
  ];
  assert.deepEqual(planExamStudyDates(requested, "18:00", existing, null), { toCreate: ["2026-12-09", "2026-12-14"], duplicates: ["2026-12-07"] });
  assert.deepEqual(planExamStudyDates(["2026-12-07"], "18:00", existing, "a"), { toCreate: ["2026-12-07"], duplicates: [] });
});

test("batch dates remain independent for teacher attendance and parent leave", () => {
  const dates = ["2026-12-07", "2026-12-09", "2026-12-16"];
  const sessions = dates.map((date) => ({ course_category: "primary_exam_study", start_date: date, day_of_week: examStudyWeekday(date) }));
  assert.equal(sessions.filter((session) => isCourseScheduledOnDate(session, "2026-12-16")).length, 1);
  assert.equal(sessions.some((session) => isCourseScheduledOnDate(session, "2026-12-23")), false);
});

test("roster changes add or remove only bindings in explicitly selected sessions", () => {
  const relations = [
    { course_id: "new-one", student_id: "kept" },
    { course_id: "new-one", student_id: "removed" },
    { course_id: "prior", student_id: "removed" },
  ];
  const { additions, removals } = planExamStudyRoster(["new-one", "new-two"], ["kept", "kept", "added"], relations, "2026-12-07");
  assert.deepEqual(additions.map((row) => [row.course_id, row.student_id]), [["new-one", "added"], ["new-two", "kept"], ["new-two", "added"]]);
  assert.deepEqual(removals, [{ course_id: "new-one", student_id: "removed" }]);
  assert.deepEqual(planExamStudyRoster(["new-two"], ["added"], relations, "2026-12-07").removals, []);
});

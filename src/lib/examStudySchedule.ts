export const maxExamStudyDates = 60;
const dayMs = 24 * 60 * 60 * 1000;
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

export function isExamStudyDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return false;
  const parsed = asDate(date);
  return Number.isFinite(parsed.getTime()) && dateKey(parsed) === date;
}

export const examStudyWeekday = (date: string) => {
  const day = asDate(date).getUTCDay();
  return Number.isFinite(day) ? day || 7 : 0;
};
export const sortExamStudyDates = (dates: string[]) => [...new Set(dates)].sort();

export function examStudyDatesForWeekdays(from: string, to: string, weekdays: number[]) {
  if (!isExamStudyDate(from) || !isExamStudyDate(to) || from > to) throw new Error("請選擇正確的起始與結束日期。");
  const wanted = new Set(weekdays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7));
  if (!wanted.size) throw new Error("請至少選擇一個星期。");
  const start = asDate(from).getTime();
  const end = asDate(to).getTime();
  if ((end - start) / dayMs >= 366) throw new Error("日期範圍請勿超過 366 天。");

  const dates: string[] = [];
  for (let day = start; day <= end; day += dayMs) {
    const date = new Date(day);
    if (wanted.has(date.getUTCDay() || 7)) dates.push(dateKey(date));
  }
  return dates;
}

export const shiftExamStudyMonth = (month: string, change: number) => {
  const date = asDate(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + change);
  return dateKey(date).slice(0, 7);
};

export function examStudyCalendar(month: string) {
  const first = `${month}-01`;
  const end = asDate(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const days = end.getUTCDate();
  return Array.from({ length: 42 }, (_, index) => {
    const number = index - (examStudyWeekday(first) - 1) + 1;
    return number >= 1 && number <= days ? `${month}-${String(number).padStart(2, "0")}` : null;
  });
}

type ScheduledStudy = { id: string; start_date: string | null; start_time: string | null };

export function planExamStudyDates(dates: string[], startTime: string, existing: ScheduledStudy[], editingId: string | null) {
  const occupied = new Set(existing.filter((course) => course.id !== editingId && course.start_time?.slice(0, 5) === startTime)
    .map((course) => course.start_date));
  const requested = sortExamStudyDates(dates);
  return { toCreate: requested.filter((date) => !occupied.has(date)), duplicates: requested.filter((date) => occupied.has(date)) };
}

export function planExamStudyRoster(
  courseIds: string[], studentIds: string[], relations: { course_id: string; student_id: string }[], startDate: string,
) {
  const courses = new Set(courseIds);
  const roster = new Set(studentIds);
  const existing = relations.filter((relation) => courses.has(relation.course_id));
  const assigned = new Set(existing.map((relation) => `${relation.course_id}:${relation.student_id}`));
  const additions = Array.from(courses).flatMap((courseId) => Array.from(roster)
    .filter((studentId) => !assigned.has(`${courseId}:${studentId}`))
    .map((studentId) => ({ course_id: courseId, student_id: studentId, start_date: startDate })));
  const removals = existing.filter((relation) => !roster.has(relation.student_id));
  return { additions, removals };
}

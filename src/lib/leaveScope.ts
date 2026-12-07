export const courseLeaveScopes = ["primary_exam_study", "primary_math", "primary_english"] as const;
export type CourseLeaveScope = typeof courseLeaveScopes[number];
export type ParentLeaveScope = "all_day" | "meal_only" | CourseLeaveScope;

export const leaveScopeLabels: Record<ParentLeaveScope, string> = {
  all_day: "全天請假",
  primary_exam_study: "只請假段考留班",
  primary_math: "只請假數學班",
  primary_english: "只請假美語班",
  meal_only: "只取消訂餐",
};

export const isParentLeaveScope = (value: unknown): value is ParentLeaveScope =>
  typeof value === "string" && Object.hasOwn(leaveScopeLabels, value);

export const isAllDayLeaveRecord = (record: { metadata?: Record<string, unknown> | null }) =>
  !record.metadata?.course_id;

export type TodayLeaveOptions = {
  date: string;
  allDay: boolean;
  mealStopped: boolean;
  courses: { id: string; name: string; category: CourseLeaveScope; absent: boolean; attended: boolean }[];
};

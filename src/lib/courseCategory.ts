export const courseCategoryOptions = [
  { value: "primary_tutoring", label: "國小全科安親" },
  { value: "primary_exam_study", label: "國小段考留班" },
  { value: "primary_math", label: "國小數學素養班" },
  { value: "primary_english", label: "國小美語班" },
  { value: "primary_talent", label: "國小才藝班" },
  { value: "junior", label: "國中單科" },
] as const;

export type CourseCategory = typeof courseCategoryOptions[number]["value"];

type CourseLike = {
  name?: string | null;
  grade?: string | null;
  course_category?: string | null;
  attendance_section?: string | null;
};

const categoryValues = new Set<string>(courseCategoryOptions.map((option) => option.value));
export function resolveCourseCategory(course: CourseLike): CourseCategory {
  if (course.course_category && categoryValues.has(course.course_category)) {
    return course.course_category as CourseCategory;
  }
  if (course.attendance_section === "junior" || /^(國|高)/.test(course.grade || "")) return "junior";
  const name = course.name || "";
  if (/數學|數理|素養/.test(name)) return "primary_math";
  if (/美語|英語|英文/.test(name)) return "primary_english";
  if (/才藝|美術|繪畫|畫畫|音樂|舞蹈|書法|桌遊|程式|機器人|珠心算/.test(name)) return "primary_talent";
  return "primary_tutoring";
}

export function getCourseCategoryLabel(course: CourseLike) {
  const category = resolveCourseCategory(course);
  return courseCategoryOptions.find((option) => option.value === category)?.label || "國小課輔";
}

type ScheduledCourse = CourseLike & {
  start_date?: string | null;
  day_of_week?: number | null;
};

export function isExamStudyCourse(course: CourseLike) {
  return resolveCourseCategory(course) === "primary_exam_study";
}

export function isCourseScheduledOnDate(course: ScheduledCourse, date: string) {
  if (isExamStudyCourse(course)) return course.start_date === date;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return Number.isInteger(weekday) && (weekday || 7) === Number(course.day_of_week) && (!course.start_date || course.start_date <= date);
}

export function getCourseAttendanceSection(course: CourseLike) {
  if (course.attendance_section === "hidden") return "hidden" as const;
  return resolveCourseCategory(course) === "junior" ? "junior" as const : "primary" as const;
}

export function isPrimaryCategory(category: CourseCategory) {
  return category !== "junior";
}

import { resolveCourseCategory } from "./courseCategory";

type SeriesCourse = {
  name: string;
  grade: string | null;
  start_time: string | null;
  end_time: string | null;
  attendance_section?: string | null;
  course_category?: string | null;
  start_date?: string | null;
};

const courseKeyParts = (course: SeriesCourse, category: ReturnType<typeof resolveCourseCategory>) => [
  course.name || "",
  course.grade || "",
  course.start_time?.slice(0, 5) || "",
  course.end_time?.slice(0, 5) || "",
  course.attendance_section || "auto",
  category,
];

export const courseSeriesKey = (course: SeriesCourse) => {
  const category = resolveCourseCategory(course);
  const parts = courseKeyParts(course, category);
  if (category === "primary_exam_study") parts.push(course.start_date || "");
  return parts.join("::");
};

// Only the course list groups exam sessions across dates. Attendance and roster keys retain the date.
export const courseScheduleListKey = (course: SeriesCourse) => {
  const category = resolveCourseCategory(course);
  const item = category === "primary_exam_study" && course.attendance_section !== "hidden"
    ? { ...course, attendance_section: "auto" } : course;
  return courseKeyParts(item, category).join("::");
};

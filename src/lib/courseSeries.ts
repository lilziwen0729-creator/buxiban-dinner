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

export const courseSeriesKey = (course: SeriesCourse) => {
  const category = resolveCourseCategory(course);
  return [
    course.name || "",
    course.grade || "",
    course.start_time?.slice(0, 5) || "",
    course.end_time?.slice(0, 5) || "",
    course.attendance_section || "auto",
    category,
    ...(category === "primary_exam_study" ? [course.start_date || ""] : []),
  ].join("::");
};

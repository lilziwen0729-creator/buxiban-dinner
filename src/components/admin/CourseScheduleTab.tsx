"use client";

import { useEffect, useMemo, useState } from "react";
import { logOperation } from "@/lib/operationLog";
import { getToday } from "@/lib/date";
import { supabase } from "@/lib/supabase";
import { fetchAllStudentCourses } from "@/lib/studentCourses";
import { isCourseActive, isCourseSeriesActive, setCourseSeriesActive } from "@/lib/courseActivity";
import { courseScheduleListKey, courseSeriesKey } from "@/lib/courseSeries";
import { examStudyWeekday, isExamStudyDate, maxExamStudyDates, planExamStudyDates, planExamStudyRoster, sortExamStudyDates } from "@/lib/examStudySchedule";
import ExamStudyDatesPicker from "@/components/admin/ExamStudyDatesPicker";
import {
  courseCategoryOptions,
  getCourseAttendanceSection,
  getCourseCategoryLabel,
  isCourseScheduledOnDate,
  isExamStudyCourse,
  resolveCourseCategory,
  type CourseCategory,
} from "@/lib/courseCategory";

type Course = {
  id: string;
  name: string;
  grade: string | null;
  day_of_week: number;
  start_date?: string | null;
  start_time: string | null;
  end_time: string | null;
  attendance_section?: "auto" | "primary" | "junior" | "hidden" | null;
  course_category?: CourseCategory | null;
  is_active?: boolean | null;
};

type Student = {
  id: string;
  name: string;
  grade: string;
  enrollment_status?: string;
};

type StudentCourse = {
  id: string;
  student_id: string;
  course_id: string;
  start_date?: string | null;
  created_at?: string | null;
};

type CourseSeries = {
  key: string;
  representative: Course;
  courses: Course[];
};

type CourseStatusFilter = "active" | "inactive" | "all";

const filterCourseSeries = (series: CourseSeries, status: CourseStatusFilter): CourseSeries | null => {
  if (status === "all") return series;
  const active = status === "active";
  if (!isExamStudyCourse(series.representative)) return isCourseSeriesActive(series.courses) === active ? series : null;
  const courses = series.courses.filter((course) => isCourseActive(course) === active);
  return courses.length ? { ...series, representative: courses[0], courses } : null;
};

const weekdays = [
  { value: 1, label: "週一" },
  { value: 2, label: "週二" },
  { value: 3, label: "週三" },
  { value: 4, label: "週四" },
  { value: 5, label: "週五" },
  { value: 6, label: "週六" },
  { value: 7, label: "週日" },
];

const gradeOrder = ["大班", "小一", "小二", "小三", "小四", "小五", "小六", "國一", "國二", "國三", "高一"];
const emptyForm = {
  name: "",
  grade: "小一",
  day_of_week: 1,
  start_date: "",
  start_time: "",
  end_time: "",
  attendance_section: "auto" as "auto" | "hidden",
  course_category: "primary_tutoring" as CourseCategory,
};

const normalizeTime = (time: string | null) => time ? time.slice(0, 5) : "";
const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
const attendanceSectionOptions = [
  { value: "auto", label: "顯示", hint: "依課程類型出現在對應的點名分頁" },
  { value: "hidden", label: "不出現在點名", hint: "保留課程資料，不進點名選單" },
] as const;

const getAttendanceSection = (course: Course) => getCourseAttendanceSection(course);

const getAttendanceSectionLabel = (course: Course) => getAttendanceSection(course) === "hidden"
  ? "不顯示" : getCourseCategoryLabel(course);

export default function CourseScheduleTab() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentCourses, setStudentCourses] = useState<StudentCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [formData, setFormData] = useState(emptyForm);
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1]);
  const [studyDates, setStudyDates] = useState<string[]>([]);
  const [studyRosterBatchIds, setStudyRosterBatchIds] = useState<string[]>([]);
  const [applyStudyBatch, setApplyStudyBatch] = useState(false);
  const [studyNotice, setStudyNotice] = useState("");
  const [savingStudyRoster, setSavingStudyRoster] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingCourseIds, setEditingCourseIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<CourseStatusFilter>("active");
  const [studentGradeFilter, setStudentGradeFilter] = useState("all");
  const [studentKeyword, setStudentKeyword] = useState("");

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async (preferredCourseId = selectedCourseId) => {
    setLoading(true);
    const [courseRes, studentRes, relationList] = await Promise.all([
      supabase.from("courses").select("*").order("day_of_week").order("start_time").order("name"),
      supabase.from("students").select("id, name, grade, enrollment_status").order("grade").order("name"),
      fetchAllStudentCourses<StudentCourse>(),
    ]);

    const courseList = (courseRes.data || []) as Course[];

    setCourses(courseList);
    setStudents(((studentRes.data || []) as Student[]).filter((student) => (student.enrollment_status || "active") === "active").sort((a, b) => {
      const gradeA = gradeOrder.indexOf(a.grade);
      const gradeB = gradeOrder.indexOf(b.grade);
      return (gradeA === -1 ? 99 : gradeA) - (gradeB === -1 ? 99 : gradeB) || a.name.localeCompare(b.name, "zh-TW");
    }));
    setStudentCourses(relationList);

    const nextSelected = courseList.some((course) => course.id === preferredCourseId)
      ? preferredCourseId
      : courseList.find(isCourseActive)?.id || "";
    setSelectedCourseId(nextSelected);
    setSelectedStudentIds(relationList.filter((item) => item.course_id === nextSelected).map((item) => item.student_id));
    setLoading(false);
  };

  const selectedCourse = courses.find((course) => course.id === selectedCourseId);
  const selectedCourseKey = selectedCourse ? courseSeriesKey(selectedCourse) : "";
  const selectedCourseSeries = useMemo(() => {
    if (!selectedCourseKey) return [];
    return courses
      .filter((course) => courseSeriesKey(course) === selectedCourseKey)
      .sort((a, b) => Number(a.day_of_week || 99) - Number(b.day_of_week || 99));
  }, [courses, selectedCourseKey]);
  const selectedCourseIds = selectedCourseSeries.length > 0
    ? selectedCourseSeries.map((course) => course.id)
    : selectedCourseId ? [selectedCourseId] : [];
  const selectedCourseIdsKey = [...selectedCourseIds].sort().join(",");
  const selectedCourseGrade = selectedCourse?.grade;

  useEffect(() => {
    const targetCourseIds = new Set(selectedCourseIdsKey.split(",").filter(Boolean));
    setSelectedStudentIds(Array.from(new Set(studentCourses
      .filter((item) => targetCourseIds.has(item.course_id))
      .map((item) => item.student_id))));
    if (selectedCourseGrade) setStudentGradeFilter(selectedCourseGrade);
  }, [selectedCourseId, selectedCourseKey, selectedCourseIdsKey, selectedCourseGrade, studentCourses]);

  const courseSeries = useMemo(() => {
    const sortedCourses = [...courses].sort((a, b) => {
      const gradeA = gradeOrder.indexOf(a.grade || "");
      const gradeB = gradeOrder.indexOf(b.grade || "");
      return (gradeA === -1 ? 99 : gradeA) - (gradeB === -1 ? 99 : gradeB)
        || Number(a.day_of_week || 99) - Number(b.day_of_week || 99)
        || normalizeTime(a.start_time).localeCompare(normalizeTime(b.start_time))
        || a.name.localeCompare(b.name, "zh-TW");
    });
    const seriesMap = new Map<string, CourseSeries>();
    sortedCourses.forEach((course) => {
      const key = courseScheduleListKey(course);
      const current = seriesMap.get(key);
      if (current) {
        current.courses.push(course);
      } else {
        seriesMap.set(key, { key, representative: course, courses: [course] });
      }
    });
    return Array.from(seriesMap.values()).map((series) => {
      if (!isExamStudyCourse(series.representative)) return series;
      series.courses.sort((a, b) => (a.start_date || "").localeCompare(b.start_date || ""));
      return { ...series, representative: series.courses[0] };
    });
  }, [courses]);

  const courseStats = useMemo(() => {
    const active = courseSeries.filter((series) => filterCourseSeries(series, "active")).length;
    const inactive = courseSeries.filter((series) => filterCourseSeries(series, "inactive")).length;
    return { total: courseSeries.length, active, inactive };
  }, [courseSeries]);

  const groupedCourses = useMemo(() => {
    const seriesList = courseSeries.map((series) => filterCourseSeries(series, statusFilter)).filter((series) => series !== null);

    return [
      { key: "primary_tutoring", label: "國小全科安親", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && resolveCourseCategory(item.representative) === "primary_tutoring") },
      { key: "primary_exam_study", label: "國小段考留班", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && isExamStudyCourse(item.representative))
        .sort((a, b) => (a.representative.start_date || "").localeCompare(b.representative.start_date || "")) },
      { key: "primary_math", label: "國小數學素養班", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && resolveCourseCategory(item.representative) === "primary_math") },
      { key: "primary_english", label: "國小美語班", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && resolveCourseCategory(item.representative) === "primary_english") },
      { key: "primary_talent", label: "國小才藝班", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && resolveCourseCategory(item.representative) === "primary_talent") },
      { key: "junior", label: "國中單科", series: seriesList.filter((item) => getAttendanceSection(item.representative) !== "hidden" && resolveCourseCategory(item.representative) === "junior") },
      { key: "hidden", label: "不顯示點名", hint: "保留資料但不進點名選單", series: seriesList.filter((item) => getAttendanceSection(item.representative) === "hidden") },
    ].filter((group) => group.series.length > 0);
  }, [courseSeries, statusFilter]);

  const examStudy = formData.course_category === "primary_exam_study";
  const editingExamStudy = editingCourseId && courses.some((course) => course.id === editingCourseId && isExamStudyCourse(course));

  const studentsInSelectedCourse = students.filter((student) => selectedStudentIds.includes(student.id));
  const visibleStudents = students.filter((student) => {
    const keyword = studentKeyword.trim().toLowerCase();
    if (studentGradeFilter !== "all" && student.grade !== studentGradeFilter) return false;
    if (!keyword) return true;
    return [student.name, student.grade].some((value) => (value || "").toLowerCase().includes(keyword));
  });
  const visibleStudentIds = visibleStudents.map((student) => student.id);
  const allVisibleSelected = visibleStudentIds.length > 0 && visibleStudentIds.every((id) => selectedStudentIds.includes(id));
  const selectedStudyDate = selectedCourse && isExamStudyCourse(selectedCourse) ? selectedCourse.start_date : null;
  const availableStudyBatch = selectedStudyDate && selectedStudyDate >= getToday() && studyRosterBatchIds.includes(selectedCourseId)
    ? courses.filter((course) => isExamStudyCourse(course) && studyRosterBatchIds.includes(course.id) && (course.start_date || "") >= getToday()) : [];
  const studyRosterTargetIds = applyStudyBatch && availableStudyBatch.length > 1
    ? availableStudyBatch.map((course) => course.id) : [selectedCourseId];
  const tutoringCourses = selectedStudyDate ? courses.filter((course) => isCourseActive(course)
    && course.grade === selectedCourseGrade && resolveCourseCategory(course) === "primary_tutoring"
    && getAttendanceSection(course) !== "hidden" && (!course.start_date || course.start_date <= selectedStudyDate)) : [];
  const tutoringOnStudyDate = selectedStudyDate ? tutoringCourses.filter((course) => isCourseScheduledOnDate(course, selectedStudyDate)) : [];
  const tutoringIds = new Set((tutoringOnStudyDate.length ? tutoringOnStudyDate : tutoringCourses).map((course) => course.id));
  const tutoringRoster = new Set(studentCourses.filter((item) => tutoringIds.has(item.course_id)
    && (!item.start_date || !selectedStudyDate || item.start_date <= selectedStudyDate)).map((item) => item.student_id));
  const studyRosterToAdd = students.filter((student) => tutoringRoster.has(student.id)).map((student) => student.id);

  const selectVisibleStudents = () => {
    if (visibleStudentIds.length === 0) return;
    setSelectedStudentIds((current) => Array.from(new Set([...current, ...visibleStudentIds])));
  };

  const clearVisibleStudents = () => {
    if (visibleStudentIds.length === 0) return;
    const visibleSet = new Set(visibleStudentIds);
    setSelectedStudentIds((current) => current.filter((id) => !visibleSet.has(id)));
  };

  const resetForm = () => {
    setFormData(emptyForm);
    setSelectedWeekdays([emptyForm.day_of_week]);
    setStudyDates([]);
    setEditingCourseId(null);
    setEditingCourseIds([]);
  };

  const editCourse = (course: Course) => {
    setStudyNotice("");
    const series = courses
      .filter((item) => courseSeriesKey(item) === courseSeriesKey(course))
      .sort((a, b) => Number(a.day_of_week || 99) - Number(b.day_of_week || 99));
    const weekdaysInSeries = series.map((item) => item.day_of_week || 1);
    setEditingCourseId(course.id);
    setEditingCourseIds(series.length > 0 ? series.map((item) => item.id) : [course.id]);
    setSelectedCourseId(course.id);
    setFormData({
      name: course.name || "",
      grade: course.grade || emptyForm.grade,
      day_of_week: course.day_of_week || 1,
      start_date: course.start_date || "",
      start_time: normalizeTime(course.start_time),
      end_time: normalizeTime(course.end_time),
      attendance_section: course.attendance_section === "hidden" ? "hidden" : "auto",
      course_category: resolveCourseCategory(course),
    });
    setSelectedWeekdays(weekdaysInSeries.length > 0 ? weekdaysInSeries : [course.day_of_week || 1]);
  };

  const saveCourse = async () => {
    if (!formData.name.trim()) return alert("請輸入課程名稱。");
    if (!examStudy && selectedWeekdays.length === 0) return alert("請至少選擇一個上課星期。");
    const examDates = examStudy ? (editingCourseId ? [formData.start_date] : sortExamStudyDates(studyDates)) : [];
    if (examStudy && (!examDates.length || examDates.length > maxExamStudyDates || examDates.some((date) => !isExamStudyDate(date) || (!editingCourseId && date < getToday())))) {
      return alert("請選擇有效的留班日期。新增日期不可早於今天。");
    }
    if (examStudy && (!formData.start_time || !formData.end_time || formData.start_time >= formData.end_time)) return alert("請設定正確的留班開始及結束時間。");
    if (editingCourseId && Boolean(editingExamStudy) !== examStudy) return alert("請另建留班課程，以保留原課程紀錄。");
    if (saving || statusSaving) return;

    setSaving(true);
    const basePayload = {
      name: formData.name.trim(),
      grade: formData.grade || null,
      start_date: formData.start_date || getToday(),
      start_time: formData.start_time || null,
      end_time: formData.end_time || null,
      attendance_section: formData.attendance_section || "auto",
      course_category: formData.course_category,
    };

    try {
      if (examStudy) {
        const existing = await supabase.from("courses").select("id,start_date,start_time")
          .eq("course_category", "primary_exam_study").eq("name", basePayload.name).eq("grade", formData.grade).in("start_date", examDates);
        if (existing.error) throw existing.error;
        const { toCreate, duplicates } = planExamStudyDates(examDates, formData.start_time, existing.data || [], editingCourseId);
        if (editingCourseId && duplicates.length) throw new Error("這個班級在同一日期和時間已有留班。");
        const rows = toCreate.map((date) => ({ ...basePayload, start_date: date, day_of_week: examStudyWeekday(date) }));
        if (!rows.length) throw new Error("選擇的日期都已有同班級、同時間的留班，請從課程清單編輯。");
        if (editingCourseId && courses.find((course) => course.id === editingCourseId)?.start_date !== rows[0].start_date) {
          const { count, error } = await supabase.from("attendance_logs").select("id", { count: "exact", head: true }).eq("course_id", editingCourseId);
          if (error) throw error;
          if (count) throw new Error("這場留班已有點名或請假紀錄，不能變更日期。");
        }
        const query = editingCourseId
          ? supabase.from("courses").update(rows[0]).eq("id", editingCourseId)
          : supabase.from("courses").insert(rows);
        const { data, error } = await query.select("id,start_date");
        if (error) throw error;
        if (!data?.length) throw new Error("尚未確認留班已儲存，請重新整理課程清單。");
        const saved = [...data].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
        if (!editingCourseId) {
          setStudyRosterBatchIds(saved.map((course) => course.id));
          setApplyStudyBatch(saved.length > 1);
          setStudyNotice(`已新增 ${saved.length} 天留班${duplicates.length ? `，略過 ${duplicates.length} 天既有場次` : ""}。`);
        } else setStudyNotice("留班已更新。");
        await logOperation({ action: editingCourseId ? "course_update" : "course_create", targetType: "course", targetId: saved[0].id, targetName: basePayload.name,
          metadata: { ...basePayload, dates: saved.map((course) => course.start_date), course_ids: saved.map((course) => course.id) } });
        resetForm();
        await fetchData(saved[0].id);
        return;
      } else if (editingCourseId) {
        const targetIds = editingCourseIds.length > 0 ? editingCourseIds : [editingCourseId];
        const existingCourses = courses.filter((course) => targetIds.includes(course.id));
        const courseByDay = new Map(existingCourses.map((course) => [Number(course.day_of_week), course]));
        const nextWeekdays = Array.from(new Set(selectedWeekdays.map(Number))).sort((a, b) => a - b);
        const keepCourseIds: string[] = [];
        const insertedCourseIds: string[] = [];

        for (const day of nextWeekdays) {
          const existing = courseByDay.get(day);
          const payload = { ...basePayload, day_of_week: Number(day) };
          if (existing) {
            const { error } = await supabase.from("courses").update(payload).eq("id", existing.id);
            if (error) {
              const { start_date, ...fallbackPayload } = payload;
              const fallbackResult = await supabase.from("courses").update(fallbackPayload).eq("id", existing.id);
              if (fallbackResult.error) throw fallbackResult.error;
            }
            keepCourseIds.push(existing.id);
          } else {
            const insertPayload = {
              ...payload,
              ...(existingCourses.some((course) => course.is_active !== undefined)
                ? { is_active: isCourseSeriesActive(existingCourses) } : {}),
            };
            const insertResult = await supabase.from("courses").insert(insertPayload).select("id").single();
            if (insertResult.error) {
              const { start_date, ...fallbackPayload } = insertPayload;
              const fallbackResult = await supabase.from("courses").insert(fallbackPayload).select("id").single();
              if (fallbackResult.error) throw fallbackResult.error;
              if (fallbackResult.data?.id) insertedCourseIds.push(fallbackResult.data.id);
            } else if (insertResult.data?.id) {
              insertedCourseIds.push(insertResult.data.id);
            }
          }
        }

        const idsToDelete = existingCourses
          .filter((course) => !nextWeekdays.includes(Number(course.day_of_week)))
          .map((course) => course.id);
        if (idsToDelete.length > 0) {
          const { error } = await supabase.from("courses").delete().in("id", idsToDelete);
          if (error) throw error;
        }

        if (insertedCourseIds.length > 0) {
          const relationsToCopy = studentCourses.filter((relation) => targetIds.includes(relation.course_id));
          const relationByStudent = new Map<string, StudentCourse>();
          relationsToCopy.forEach((relation) => {
            if (!relationByStudent.has(relation.student_id)) relationByStudent.set(relation.student_id, relation);
          });
          const relationRows = insertedCourseIds.flatMap((courseId) =>
            Array.from(relationByStudent.values()).map((relation) => ({
              course_id: courseId,
              student_id: relation.student_id,
              start_date: relation.start_date || relation.created_at?.slice(0, 10) || getToday(),
            }))
          );
          if (relationRows.length > 0) {
            const { error } = await supabase
              .from("student_courses")
              .upsert(relationRows, { onConflict: "student_id,course_id" });
            if (error) {
              const fallbackRows = relationRows.map(({ start_date, ...row }) => row);
              const fallbackResult = await supabase
                .from("student_courses")
                .upsert(fallbackRows, { onConflict: "student_id,course_id" });
              if (fallbackResult.error) throw fallbackResult.error;
            }
          }
        }
        await logOperation({
          action: "course_update",
          targetType: "course",
          targetId: editingCourseId,
          targetName: basePayload.name,
          metadata: {
            ...basePayload,
            weekdays: nextWeekdays,
            updated_course_ids: keepCourseIds,
            inserted_course_ids: insertedCourseIds,
            deleted_course_ids: idsToDelete,
          },
        });
        setSelectedCourseId(keepCourseIds[0] || insertedCourseIds[0] || "");
      } else {
        const rows = selectedWeekdays.map((day) => ({ ...basePayload, day_of_week: Number(day) }));
        const firstInsert = await supabase.from("courses").insert(rows).select("id");
        let data = firstInsert.data;
        let error = firstInsert.error;
        if (error) {
          const fallbackRows = rows.map(({ start_date, ...row }) => row);
          const fallbackResult = await supabase.from("courses").insert(fallbackRows).select("id");
          data = fallbackResult.data;
          error = fallbackResult.error;
        }
        if (error) throw error;
        await logOperation({
          action: "course_create",
          targetType: "course",
          targetId: data?.[0]?.id,
          targetName: basePayload.name,
          metadata: { ...basePayload, weekdays: selectedWeekdays, created_count: data?.length || rows.length },
        });
        if (data?.[0]?.id) setSelectedCourseId(data[0].id);
      }

      resetForm();
      await fetchData();
    } catch (err: any) {
      alert("儲存課程失敗：" + (err?.message || "請稍後再試"));
    } finally {
      setSaving(false);
    }
  };

  const deleteCourse = async (course: Course) => {
    if (!confirm(`確定刪除「${course.name}」？\n學生綁定也會一併移除。`)) return;
    const { error } = await supabase.from("courses").delete().eq("id", course.id);
    if (error) return alert("刪除課程失敗：" + error.message);

    await logOperation({
      action: "course_delete",
      targetType: "course",
      targetId: course.id,
      targetName: course.name,
    });
    if (selectedCourseId === course.id) setSelectedCourseId("");
    fetchData();
  };

  const deleteCourseSeries = async (series: CourseSeries) => {
    if (saving || statusSaving) return;
    const course = series.representative;
    const weekdayText = series.courses
      .map((item) => weekdays.find((day) => day.value === item.day_of_week)?.label || `週${item.day_of_week}`)
      .join("、");
    const scope = isExamStudyCourse(course) ? `只刪除 ${course.start_date} 這場留班。` : `包含：${weekdayText}`;
    if (!confirm(`確定刪除「${course.name}」？\n${scope}\n學生綁定也會一併移除。`)) return;
    const { error } = await supabase.from("courses").delete().in("id", series.courses.map((item) => item.id));
    if (error) return alert("刪除課程失敗：" + error.message);

    await logOperation({
      action: "course_delete",
      targetType: "course",
      targetId: course.id,
      targetName: course.name,
      metadata: { deleted_course_ids: series.courses.map((item) => item.id), weekdays: weekdayText, ...(isExamStudyCourse(course) ? { date: course.start_date } : {}) },
    });
    if (series.courses.some((item) => item.id === selectedCourseId)) setSelectedCourseId("");
    fetchData();
  };

  const toggleCourseActive = async (series: CourseSeries) => {
    if (saving || statusSaving) return;
    const isActive = !isCourseSeriesActive(series.courses);
    const actionLabel = isActive ? "重新啟用" : "停用";
    const course = series.representative;
    const scope = isExamStudyCourse(course) ? `只調整 ${course.start_date} 這場留班，其他日期不變。` : isActive
      ? "所有上課日會恢復原本的點名顯示設定。"
      : "所有上課日都會停止出現在每日點名，學生名單與歷史紀錄會保留。";
    if (!confirm(`${actionLabel}「${course.name}」？\n${scope}`)) return;

    setStatusSaving(series.key);
    try {
      const ids = series.courses.map((course) => course.id);
      await setCourseSeriesActive(ids, isActive);
      setCourses((current) => current.map((course) => ids.includes(course.id)
        ? { ...course, is_active: isActive } : course));
      // Keep the changed course visible so its new status and roster can be checked.
      if (statusFilter !== "all") setStatusFilter("all");
      await logOperation({
        action: "course_update",
        targetType: "course",
        targetId: series.representative.id,
        targetName: series.representative.name,
        metadata: { action: actionLabel, is_active: isActive, course_ids: ids },
      });
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error ? String(error.message) : "請稍後再試";
      alert(`${actionLabel}課程失敗：${message}`);
    } finally {
      setStatusSaving(null);
    }
  };

  const toggleStudent = (studentId: string) => {
    setSelectedStudentIds((current) =>
      current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId]
    );
  };

  const saveExamStudyRoster = async () => {
    if (!selectedStudyDate || savingStudyRoster) return;
    const targetIds = studyRosterTargetIds;
    const applyToMany = targetIds.length > 1;
    const roster = new Set(selectedStudentIds);
    if (applyToMany && !roster.size) return alert("請先勾選這批留班要參加的學生。");
    setSavingStudyRoster(true);
    try {
      const { additions, removals } = planExamStudyRoster(targetIds, selectedStudentIds, studentCourses, getToday());
      if (additions.length) {
        const { error } = await supabase.from("student_courses").upsert(additions, { onConflict: "student_id,course_id", ignoreDuplicates: true });
        if (error) throw error;
      }
      const studentsToRemove = Array.from(new Set(removals.map((item) => item.student_id)));
      if (studentsToRemove.length) {
        const { error } = await supabase.from("student_courses").delete().in("course_id", targetIds).in("student_id", studentsToRemove);
        if (error) throw error;
      }
      await fetchData(selectedCourseId);
      if (applyToMany) {
        setStudyRosterBatchIds([]);
        setApplyStudyBatch(false);
      }
      setStudyNotice(`已儲存 ${targetIds.length} 天的留班名單，共 ${roster.size} 位學生。`);
      void logOperation({ action: "course_update", targetType: "course", targetId: selectedCourseId, targetName: selectedCourse?.name,
        metadata: { assigned_students: roster.size, added: additions.length, removed: removals.length, synced_course_ids: targetIds } });
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error ? String(error.message) : "請稍後再試";
      alert(`儲存留班名單失敗：${message}`);
    } finally {
      setSavingStudyRoster(false);
    }
  };

  const saveCourseStudents = async () => {
    if (!selectedCourseId) return alert("請先選擇課程。");
    if (selectedStudyDate) return saveExamStudyRoster();

    const targetCourseIds = selectedCourseIds.length > 0 ? selectedCourseIds : [selectedCourseId];
    const targetCourseIdSet = new Set(targetCourseIds);
    const currentRelations = studentCourses.filter((item) => targetCourseIdSet.has(item.course_id));
    const currentIds = new Set(currentRelations.map((item) => item.student_id));
    const startDateByStudent = new Map(
      currentRelations.map((item) => [
        item.student_id,
        item.start_date || item.created_at?.slice(0, 10) || getToday(),
      ])
    );
    const idsToAdd = selectedStudentIds.filter((studentId) => !currentIds.has(studentId));
    const idsToRemove = Array.from(currentIds).filter((studentId) => !selectedStudentIds.includes(studentId));

    if (currentRelations.length > 0) {
      const { error: deleteError } = await supabase
        .from("student_courses")
        .delete()
        .in("course_id", targetCourseIds);
      if (deleteError) return alert("更新學生名單失敗：" + deleteError.message);
    }

    const rows = targetCourseIds.flatMap((courseId) =>
      selectedStudentIds
        .map((studentId) => ({
          course_id: courseId,
          student_id: studentId,
          start_date: startDateByStudent.get(studentId) || getToday(),
        }))
    );
    if (rows.length > 0) {
      const { error: insertError } = await supabase
        .from("student_courses")
        .upsert(rows, { onConflict: "student_id,course_id" });
      if (insertError) {
        const fallbackRows = rows.map(({ start_date, ...row }) => row);
        const { error: fallbackError } = await supabase
          .from("student_courses")
          .upsert(fallbackRows, { onConflict: "student_id,course_id" });
        if (fallbackError) return alert("更新學生名單失敗：" + fallbackError.message);
      }
    }

    const { data: refreshedRelations, error: refreshError } = await supabase
      .from("student_courses")
      .select("*")
      .in("course_id", targetCourseIds);
    if (refreshError) return alert("更新學生名單後重新讀取失敗：" + refreshError.message);

    const refreshedStudentIds = new Set((refreshedRelations || []).map((item) => item.student_id));
    const missingStudentNames = selectedStudentIds
      .filter((studentId) => !refreshedStudentIds.has(studentId))
      .map((studentId) => students.find((student) => student.id === studentId)?.name || studentId);
    if (missingStudentNames.length > 0) {
      return alert(`更新學生名單未完成，以下學生沒有寫入課程：${missingStudentNames.join("、")}`);
    }

    const expectedCount = selectedStudentIds.length * targetCourseIds.length;
    if ((refreshedRelations || []).length !== expectedCount) {
      return alert(`更新學生名單未完成：預期 ${expectedCount} 筆綁定，目前只有 ${(refreshedRelations || []).length} 筆。`);
    }

    setStudentCourses((current) => [
      ...current.filter((item) => !targetCourseIdSet.has(item.course_id)),
      ...((refreshedRelations || []) as StudentCourse[]),
    ]);
    setSelectedStudentIds(Array.from(refreshedStudentIds));

    await logOperation({
      action: "course_update",
      targetType: "course",
      targetId: selectedCourseId,
      targetName: selectedCourse?.name,
      metadata: {
        assigned_students: selectedStudentIds.length,
        added: idsToAdd.length,
        removed: idsToRemove.length,
        synced_course_ids: targetCourseIds,
      },
    });
    await fetchData();
    alert(`課程學生名單已更新，已同步 ${targetCourseIds.length} 個上課日。`);
  };

  const getCourseLabel = (course?: Course) => {
    if (!course) return "未選擇課程";
    const series = selectedCourseSeries.length > 0 ? selectedCourseSeries : [course];
    const weekday = series
      .map((item) => weekdays.find((day) => day.value === item.day_of_week)?.label || `週${item.day_of_week}`)
      .join("、");
    const timeRange = course.start_time
      ? `${normalizeTime(course.start_time)}${course.end_time ? `-${normalizeTime(course.end_time)}` : ""}`
      : "未設定時間";
    return `${course.name}｜${course.grade || "未分級"}｜${isExamStudyCourse(course) ? course.start_date || "未排定" : weekday}｜${timeRange}`;
  };

  const exportRosterCsv = async () => {
    if (!selectedCourse) return alert("請先選擇課程。");
    if (studentsInSelectedCourse.length === 0) return alert("這堂課目前沒有學生。");

    const study = isExamStudyCourse(selectedCourse);
    const header = ["序號", "年級", "學生姓名", "課程", study ? "留班日期" : "星期", "時間", "簽到", "備註"].map(csvCell).join(",");
    const weekday = (selectedCourseSeries.length > 0 ? selectedCourseSeries : [selectedCourse])
      .map((course) => weekdays.find((day) => day.value === course.day_of_week)?.label || `週${course.day_of_week}`)
      .join("、");
    const timeRange = selectedCourse.start_time
      ? `${normalizeTime(selectedCourse.start_time)}${selectedCourse.end_time ? `-${normalizeTime(selectedCourse.end_time)}` : ""}`
      : "";
    const rows = studentsInSelectedCourse.map((student, index) => [
      index + 1,
      student.grade || "未分級",
      student.name,
      selectedCourse.name,
      study ? selectedCourse.start_date : weekday,
      timeRange,
      "",
      "",
    ].map(csvCell).join(","));
    const csv = `\uFEFF${header}\n${rows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${selectedCourse.name}${study ? `_${selectedCourse.start_date}` : ""}_學生名冊.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    await logOperation({
      action: "course_roster_export",
      targetType: "course",
      targetId: selectedCourse.id,
      targetName: selectedCourse.name,
      metadata: { students: studentsInSelectedCourse.length, format: "csv" },
    });
  };

  const printRoster = async () => {
    if (!selectedCourse) return alert("請先選擇課程。");
    if (studentsInSelectedCourse.length === 0) return alert("這堂課目前沒有學生。");

    const today = new Date().toLocaleDateString("zh-TW");
    const safeText = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;",
    }[char] || char));
    const rows = studentsInSelectedCourse.map((student, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${safeText(student.grade || "未分級")}</td>
        <td>${safeText(student.name)}</td>
        <td></td>
        <td></td>
      </tr>
    `).join("");
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) return alert("瀏覽器阻擋了列印視窗，請允許彈出視窗後再試一次。");

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${safeText(selectedCourse.name)} 學生名冊</title>
          <style>
            * { box-sizing: border-box; }
            body { margin: 32px; color: #0f172a; font-family: "Microsoft JhengHei", Arial, sans-serif; }
            .meta { display: flex; justify-content: space-between; gap: 20px; border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 20px; }
            h1 { margin: 0 0 8px; font-size: 28px; }
            p { margin: 4px 0; font-weight: 700; color: #475569; }
            table { width: 100%; border-collapse: collapse; font-size: 16px; }
            th, td { border: 1px solid #cbd5e1; padding: 12px 10px; text-align: left; height: 48px; }
            th { background: #f1f5f9; font-weight: 900; }
            td:first-child, th:first-child { width: 64px; text-align: center; }
            td:nth-child(2), th:nth-child(2) { width: 100px; }
            td:nth-child(4), th:nth-child(4) { width: 130px; }
            td:nth-child(5), th:nth-child(5) { width: 220px; }
            .footer { margin-top: 18px; display: flex; justify-content: space-between; color: #64748b; font-size: 13px; font-weight: 700; }
            @media print {
              body { margin: 18mm; }
              button { display: none; }
            }
          </style>
        </head>
        <body>
          <section class="meta">
            <div>
              <h1>${safeText(selectedCourse.name)} 學生名冊</h1>
              <p>${safeText(getCourseLabel(selectedCourse))}</p>
            </div>
            <div>
              <p>列印日期：${safeText(today)}</p>
              <p>學生人數：${studentsInSelectedCourse.length} 人</p>
            </div>
          </section>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>年級</th>
                <th>學生姓名</th>
                <th>簽到</th>
                <th>備註</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
          <div class="footer">
            <span>方華補習班管理系統</span>
            <span>${safeText(selectedCourse.name)}</span>
          </div>
          <script>
            window.onload = () => {
              window.focus();
              window.print();
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();

    await logOperation({
      action: "course_roster_print",
      targetType: "course",
      targetId: selectedCourse.id,
      targetName: selectedCourse.name,
      metadata: { students: studentsInSelectedCourse.length },
    });
  };

  return (
    <div className="space-y-6">
      <section className="app-card overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50/70 p-4 sm:p-6">
          <p className="text-xs font-black uppercase tracking-widest text-amber-500">Course Schedule</p>
          <h2 className="mt-1 text-2xl font-black text-slate-950">課程排課</h2>
          <p className="mt-1 text-sm font-bold text-slate-500">設定全科安親、段考留班與其他課程的日期、時間及學生名冊。</p>
        </div>

        <div className="grid gap-4 p-4 sm:p-6 xl:grid-cols-[1.15fr_0.85fr]">
          <label className="block space-y-2">
            <span className="text-xs font-black text-slate-400">課程名稱</span>
            <input value={formData.name} onChange={(event) => setFormData({ ...formData, name: event.target.value })} className="app-input px-4 py-3 font-black" placeholder={examStudy ? "例如：小四段考留班" : "例如：國二英文班（週三）"} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">課程類型</span>
              <select value={formData.course_category} onChange={(event) => setFormData({
                ...formData, course_category: event.target.value as CourseCategory,
                grade: event.target.value === "primary_exam_study" && !/^(小|大班)/.test(formData.grade) ? "小一" : formData.grade,
              })} className="app-input px-4 py-3 font-black">
                {courseCategoryOptions.map((option) => <option key={option.value} value={option.value} disabled={Boolean(editingCourseId) && (option.value === "primary_exam_study") !== Boolean(editingExamStudy)}>{option.label}</option>)}
              </select>
            </label>
            <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">年級</span>
              <select value={formData.grade} onChange={(event) => setFormData({ ...formData, grade: event.target.value })} className="app-input px-4 py-3 font-black">
                {gradeOrder.filter((grade) => !examStudy || /^(小|大班)/.test(grade)).map((grade) => <option key={grade} value={grade}>{grade}</option>)}
              </select>
            </label>
            <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">點名狀態</span>
              <select
                value={formData.attendance_section}
                onChange={(event) => setFormData({ ...formData, attendance_section: event.target.value as typeof emptyForm.attendance_section })}
                className="app-input px-4 py-3 font-black"
              >
                {attendanceSectionOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <span className="block text-[11px] font-bold text-slate-400">
                {attendanceSectionOptions.find((option) => option.value === formData.attendance_section)?.hint}
              </span>
            </label>
            {!examStudy && <div className="space-y-2 sm:col-span-2">
              <span className="text-xs font-black text-slate-400">上課星期</span>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {weekdays.map((day) => {
                  const selected = selectedWeekdays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => {
                        setSelectedWeekdays((current) =>
                          current.includes(day.value)
                            ? current.filter((value) => value !== day.value)
                            : [...current, day.value].sort((a, b) => a - b)
                        );
                      }}
                      className={`rounded-2xl px-3 py-3 text-sm font-black transition ${
                        selected
                          ? "bg-amber-500 text-white shadow-md shadow-amber-100"
                          : "border border-rose-100 bg-white text-slate-500 hover:bg-rose-50"
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
              {editingCourseId && (
                <p className="text-[11px] font-bold text-slate-400">
                  會同步更新這組課程的上課日與學生名冊。
                </p>
              )}
            </div>}
          </div>

          {examStudy && !editingCourseId && <div className="xl:col-span-2">
            <ExamStudyDatesPicker today={getToday()} dates={studyDates} onChange={setStudyDates} disabled={saving} />
          </div>}

          <div className={`grid gap-3 ${examStudy && !editingCourseId ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
            {(!examStudy || editingCourseId) && <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">{examStudy ? "留班日期" : "課程起始日"}</span>
              <input type="date" value={formData.start_date} onChange={(event) => setFormData({ ...formData, start_date: event.target.value })} className="app-input px-4 py-3 font-black" />
            </label>}
            <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">開始時間</span>
              <input type="time" value={formData.start_time} onChange={(event) => setFormData({ ...formData, start_time: event.target.value })} className="app-input px-4 py-3 font-black" />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-black text-slate-400">結束時間</span>
              <input type="time" value={formData.end_time} onChange={(event) => setFormData({ ...formData, end_time: event.target.value })} className="app-input px-4 py-3 font-black" />
            </label>
          </div>

          <div className="flex gap-2 xl:self-end">
            <button onClick={saveCourse} disabled={saving || !!statusSaving || (examStudy && !editingCourseId && !studyDates.length)} className="app-button flex-1 bg-amber-500 px-5 text-white shadow-lg shadow-amber-100 hover:bg-amber-600">
              {saving ? "儲存中..." : examStudy ? (editingCourseId ? "儲存留班" : `新增留班（${studyDates.length} 天）`) : editingCourseId ? `儲存修改 (${selectedWeekdays.length})` : `新增課程 (${selectedWeekdays.length})`}
            </button>
            {editingCourseId && (
              <button onClick={resetForm} className="app-button app-button-secondary px-5">
                取消
              </button>
            )}
          </div>
        </div>
      </section>

      {studyNotice && <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
        <span>{studyNotice}</span>
        {availableStudyBatch.length > 0 && <a href="#course-roster" className="underline underline-offset-2">設定參加名單</a>}
      </div>}

      <section className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <div className="space-y-5">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-blue-100 bg-blue-50 p-5">
            <p className="text-xs font-black text-blue-500">課程總數</p>
            <p className="mt-2 text-3xl font-black text-blue-700">{courseStats.total}</p>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5">
            <p className="text-xs font-black text-emerald-600">目前課程學生</p>
            <p className="mt-2 text-3xl font-black text-emerald-700">{selectedStudentIds.length}</p>
          </div>
        </div>

        <div className="app-card overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/70 p-5">
            <h3 className="text-xl font-black text-slate-950">課程清單</h3>
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="課程狀態篩選">
              {([
                { value: "active", label: "啟用中", count: courseStats.active },
                { value: "inactive", label: "已停用", count: courseStats.inactive },
                { value: "all", label: "全部", count: courseStats.total },
              ] as const).map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={statusFilter === filter.value}
                  onClick={() => setStatusFilter(filter.value)}
                  className={`min-h-11 rounded-md px-2 py-2 text-sm font-bold transition ${statusFilter === filter.value
                    ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {filter.label} <span className="text-xs">{filter.count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 p-4 sm:p-5 lg:max-h-[620px] lg:overflow-y-auto">
            {loading ? (
              <div className="app-empty-state">課程讀取中...</div>
            ) : courses.length === 0 ? (
              <div className="app-empty-state">目前沒有課程，請先新增。</div>
            ) : groupedCourses.length === 0 ? (
              <div className="app-empty-state">目前沒有{statusFilter === "inactive" ? "停用" : "啟用中"}的課程。</div>
            ) : (
              groupedCourses.map((group) => (
                <section key={group.key} className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between px-1">
                    <div>
                      <h4 className="text-sm font-black text-slate-800">{group.label}</h4>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-slate-500">{group.series.length} 門</span>
                  </div>
                  {group.series.map((series) => {
                    const study = isExamStudyCourse(series.representative);
                    const course = study
                      ? series.courses.find((item) => item.id === selectedCourseId)
                        || series.courses.find((item) => (item.start_date || "") >= getToday())
                        || series.courses[series.courses.length - 1]
                      : series.representative;
                    const actionSeries = study ? { ...series, representative: course, courses: [course] } : series;
                    const weekday = series.courses
                      .map((item) => weekdays.find((day) => day.value === item.day_of_week)?.label || `週${item.day_of_week}`)
                      .join("、");
                    const seriesCourseIds = new Set(actionSeries.courses.map((item) => item.id));
                    const count = new Set(studentCourses.filter((item) => seriesCourseIds.has(item.course_id)).map((item) => item.student_id)).size;
                    const isSelected = study ? course.id === selectedCourseId : selectedCourseKey === series.key;
                    const isActive = isCourseSeriesActive(actionSeries.courses);
                    const actionScope = study ? `${course.name} ${course.start_date || "未排定"}` : course.name;
                    return (
                      <div
                        key={series.key}
                        className={`rounded-2xl border p-3 transition sm:p-4 ${
                          isSelected
                            ? "border-amber-300 bg-amber-50 shadow-sm"
                            : "border-slate-100 bg-white hover:border-amber-100 hover:bg-amber-50/40"
                        }`}
                      >
                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCourseId(course.id);
                              if (course.grade) setStudentGradeFilter(course.grade);
                            }}
                            className="min-w-0 flex-1 rounded-xl text-left focus-visible:outline-offset-4"
                          >
                            <p className={`break-words text-lg font-black ${isActive ? "text-slate-950" : "text-slate-500"}`}>{course.name}</p>
                            <p className="mt-1 text-sm font-bold text-slate-500">
                              {course.grade || "未分級"} · {study ? `${series.courses.length} 場` : weekday}
                              {course.start_time && ` · ${normalizeTime(course.start_time)}${course.end_time ? `-${normalizeTime(course.end_time)}` : ""}`}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {!isActive && <span className="rounded-md bg-slate-200 px-2 py-1 text-xs font-black text-slate-600">已停用</span>}
                              <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-black text-blue-600">{count} 位學生</span>
                              {!study && series.courses.length > 1 && <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-black text-amber-700">共用名單</span>}
                              <span className={`rounded-full px-2 py-1 text-xs font-black ${
                                getAttendanceSection(course) === "hidden" ? "bg-slate-100 text-slate-500"
                                  : resolveCourseCategory(course) === "primary_math" ? "bg-sky-50 text-sky-700"
                                  : resolveCourseCategory(course) === "primary_english" ? "bg-emerald-50 text-emerald-700"
                                  : resolveCourseCategory(course) === "primary_talent" ? "bg-fuchsia-50 text-fuchsia-700"
                                  : resolveCourseCategory(course) === "junior" ? "bg-amber-50 text-amber-700"
                                  : "bg-rose-50 text-rose-600"
                              }`}>
                                {getAttendanceSectionLabel(course)}
                              </span>
                            </div>
                          </button>
                          <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                            <button type="button" aria-label={`編輯${actionScope}`} onClick={() => editCourse(course)} disabled={saving || !!statusSaving} className="app-button app-button-secondary min-h-11 px-3 py-2 text-xs">編輯</button>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isActive}
                              aria-label={`${actionScope}：${isActive ? "停用課程" : "重新啟用課程"}`}
                              title={isActive ? "停用課程" : "重新啟用課程"}
                              disabled={saving || !!statusSaving}
                              onClick={() => toggleCourseActive(actionSeries)}
                              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <span aria-hidden="true" className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${isActive ? "bg-emerald-600" : "bg-slate-300"}`}>
                                <span className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${isActive ? "translate-x-4" : "translate-x-0"}`} />
                              </span>
                              {statusSaving === series.key ? "儲存中" : isActive ? "啟用中" : "已停用"}
                            </button>
                            <button type="button" aria-label={`刪除${actionScope}`} onClick={() => deleteCourseSeries(actionSeries)} disabled={saving || !!statusSaving} className="app-button app-button-danger min-h-11 px-3 py-2 text-xs">刪除</button>
                          </div>
                        </div>
                        {study && <div role="group" aria-label={`${course.name}的留班日期`} className="mt-3 flex max-h-28 flex-wrap items-start gap-1.5 overflow-y-auto border-t border-slate-200/70 pt-3">
                          {series.courses.map((session) => (
                            <button
                              key={session.id}
                              type="button"
                              aria-pressed={session.id === course.id}
                              disabled={saving || !!statusSaving || savingStudyRoster}
                              onClick={() => setSelectedCourseId(session.id)}
                              className={`min-h-9 rounded-md border px-2.5 text-xs font-bold ${session.id === course.id
                                ? "border-violet-300 bg-violet-100 text-violet-900"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-violet-50"}`}
                            >
                              {session.start_date || "未排定"}{statusFilter === "all" && !isCourseActive(session) && " · 停用"}
                            </button>
                          ))}
                        </div>}
                      </div>
                    );
                  })}
                </section>
              ))
            )}
          </div>
        </div>
        </div>

        <div id="course-roster" className="app-card scroll-mt-32 overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/70 p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-xl font-black text-slate-950">綁定學生</h3>
                <p className="mt-1 text-sm font-bold text-slate-500">{selectedCourse?.name || "請先選擇課程"}{selectedStudyDate && ` · ${selectedStudyDate}`}</p>
                {selectedCourse && !isCourseSeriesActive(selectedCourseSeries) && <p className="mt-1 text-xs font-bold text-slate-500">已停用</p>}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <button onClick={exportRosterCsv} disabled={!selectedCourseId || studentsInSelectedCourse.length === 0} className="app-button bg-emerald-50 text-emerald-700 hover:bg-emerald-500 hover:text-white">
                  匯出 CSV
                </button>
                <button onClick={printRoster} disabled={!selectedCourseId || studentsInSelectedCourse.length === 0} className="app-button bg-slate-950 text-white hover:bg-slate-800">
                  列印名冊
                </button>
                <button onClick={saveCourseStudents} disabled={!selectedCourseId || savingStudyRoster || loading} className="app-button app-button-primary col-span-2 sm:col-span-1">
                  {savingStudyRoster ? "儲存中…" : studyRosterTargetIds.length > 1 ? `儲存 ${studyRosterTargetIds.length} 天名單 (${selectedStudentIds.length})` : `儲存名單 (${selectedStudentIds.length})`}
                </button>
              </div>
            </div>
            {availableStudyBatch.length > 1 && <label className="mt-3 flex items-center gap-2 rounded-lg border border-violet-100 bg-violet-50 px-3 py-2 text-sm font-bold text-violet-800">
              <input type="checkbox" checked={applyStudyBatch} onChange={(event) => setApplyStudyBatch(event.target.checked)} disabled={savingStudyRoster} className="h-4 w-4 shrink-0 accent-violet-700" />
              套用到這批 {availableStudyBatch.length} 天留班
            </label>}
            {selectedStudyDate && <button type="button" disabled={savingStudyRoster || !studyRosterToAdd.some((id) => !selectedStudentIds.includes(id))}
              onClick={() => setSelectedStudentIds((current) => [...new Set([...current, ...studyRosterToAdd])])}
              className="app-button mt-3 bg-violet-50 px-3 text-violet-700 hover:bg-violet-100">
              帶入{selectedCourseGrade}全科安親名單 ({studyRosterToAdd.length})
            </button>}
            <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-[180px_minmax(180px,1fr)_auto_auto_auto]">
              <select
                value={studentGradeFilter}
                onChange={(event) => setStudentGradeFilter(event.target.value)}
                className="app-input col-span-2 px-4 py-3 text-sm font-black sm:col-span-1"
              >
                <option value="all">全部年級</option>
                {gradeOrder.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
              </select>
              <input
                value={studentKeyword}
                onChange={(event) => setStudentKeyword(event.target.value)}
                className="app-input col-span-2 px-4 py-3 text-sm font-bold sm:col-span-1"
                placeholder="搜尋學生姓名"
              />
              <button
                onClick={selectVisibleStudents}
                disabled={visibleStudentIds.length === 0 || allVisibleSelected}
                className="app-button bg-blue-50 text-blue-700 hover:bg-blue-500 hover:text-white"
              >
                全選目前名單
              </button>
              <button
                onClick={clearVisibleStudents}
                disabled={visibleStudentIds.length === 0 || !visibleStudentIds.some((id) => selectedStudentIds.includes(id))}
                className="app-button app-button-danger"
              >
                取消目前名單
              </button>
              <button
                onClick={() => {
                  setStudentGradeFilter("all");
                  setStudentKeyword("");
                }}
                className="app-button app-button-secondary col-span-2 sm:col-span-1"
              >
                清除篩選
              </button>
            </div>
          </div>

          <div className="grid gap-2 p-4 sm:p-5 md:grid-cols-2 lg:max-h-[460px] lg:overflow-y-auto">
            {!selectedCourseId ? (
              <div className="app-empty-state col-span-full">請先選擇課程。</div>
            ) : visibleStudents.length === 0 ? (
              <div className="app-empty-state col-span-full">沒有符合篩選的學生。</div>
            ) : (
              visibleStudents.map((student) => {
                const checked = selectedStudentIds.includes(student.id);
                return (
                  <label key={student.id} className={`flex cursor-pointer items-center justify-between rounded-2xl border p-4 transition ${checked ? "border-blue-300 bg-blue-50" : "border-slate-100 bg-white hover:border-blue-100 hover:bg-blue-50/40"}`}>
                    <span>
                      <span className="block font-black text-slate-800">{student.name}</span>
                      <span className="text-xs font-bold text-slate-400">{student.grade || "未分級"}</span>
                    </span>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 text-sm font-black ${checked ? "border-rose-500 bg-rose-500 text-white" : "border-slate-300 text-transparent"}`}>✓</span>
                    <input type="checkbox" className="hidden" checked={checked} onChange={() => toggleStudent(student.id)} />
                  </label>
                );
              })
            )}
          </div>

          {studentsInSelectedCourse.length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50/70 p-5">
              <p className="mb-2 text-xs font-black text-slate-400">目前課程學生</p>
              <div className="flex flex-wrap gap-2">
                {studentsInSelectedCourse.map((student) => (
                  <span key={student.id} className="rounded-full bg-white px-3 py-1 text-xs font-black text-blue-700 shadow-sm">{student.grade} · {student.name}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

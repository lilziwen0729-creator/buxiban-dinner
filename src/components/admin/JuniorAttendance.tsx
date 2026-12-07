import React from "react";
import UndoDepartureButton from "./UndoDepartureButton";
import CourseProgressPanel from "@/components/admin/CourseProgressPanel";
import { isCourseActive } from "@/lib/courseActivity";
import {
  formatTeacherStudentName,
  formatTeacherWeekday,
  teacherText,
  type TeacherLanguage,
} from "@/lib/teacherLanguage";

export default function JuniorAttendance({
  dayOfWeek, selectedCourseId, setSelectedCourseId, setSelectedIds, courses,
  juniorTab, setJuniorTab, loading, courseStudents, j_pending, j_arrived,
  j_left, j_leave, j_pre_leave = [], selectedIds, toggleSelection, handleBatchArrive,
  cancelArrive, cancelDeparture, handleBulkLeaveJunior, handleBatchLeave, cancelLeave, currentScores, handleScoreChange, saveScores, exportToCSV,
  scoreMeta = {}, handleScoreMetaChange, scoreRecords = [], scoreHistoryRecords = [],
  allScoreHistoryRecords = [], allStudents = [], studentCourses = [], sendScoreNotifications, mode = "attendance",
  language = "zh", allDayLeaveIds = new Set<string>()
}: any) {
  const teacherLanguage = language as TeacherLanguage;
  const tx = (zh: string, en: string) => teacherText(teacherLanguage, zh, en);
  const weekdayLabel = (value: number) => formatTeacherWeekday(value, teacherLanguage);
  const displayName = (student: any) => formatTeacherStudentName(student, teacherLanguage);
  const scoreSubjectOptions = ["數學", "英文", "生物", "理化"];
  const normalizeScoreSubject = (value: unknown) => {
    const subject = String(value || "").trim();
    if (["數", "數學"].includes(subject)) return "數學";
    if (["英", "英文"].includes(subject)) return "英文";
    return subject || "未設定科目";
  };
  const todaysCourses = courses.filter((c: any) => isCourseActive(c) && c.day_of_week === dayOfWeek);
  const selectedCourse = courses.find((course: any) => course.id === selectedCourseId);
  React.useEffect(() => {
    if (mode === "scores") return;
    const isTodayCourse = todaysCourses.some((course: any) => course.id === selectedCourseId);
    if (!isTodayCourse) {
      setSelectedCourseId(todaysCourses[0]?.id || "");
      setSelectedIds([]);
    }
  }, [mode, dayOfWeek, selectedCourseId, setSelectedCourseId, setSelectedIds, todaysCourses]);
  const scoreMap = new Map(scoreRecords.map((score: any) => [score.student_id, score]));
  const average = (field: "score_1" | "score_2") => {
    const values = scoreRecords
      .filter((score: any) => score[field] !== null && score[field] !== undefined && String(score[field]).trim() !== "")
      .map((score: any) => Number(score[field]))
      .filter((value: number) => Number.isFinite(value));
    if (values.length === 0) return "-";
    return (values.reduce((sum: number, value: number) => sum + value, 0) / values.length).toFixed(1);
  };
  const rankByField = (field: "score_1" | "score_2") => {
    const sorted = scoreRecords
      .filter((score: any) => score[field] !== null && score[field] !== undefined && String(score[field]).trim() !== "")
      .map((score: any) => ({ studentId: score.student_id, value: Number(score[field]) }))
      .filter((item: any) => Number.isFinite(item.value))
      .sort((a: any, b: any) => b.value - a.value);
    const ranks = new Map<string, number>();
    let previousValue: number | null = null;
    let previousRank = 0;
    sorted.forEach((item: any, index: number) => {
      const rank = previousValue === item.value ? previousRank : index + 1;
      ranks.set(item.studentId, rank);
      previousValue = item.value;
      previousRank = rank;
    });
    return ranks;
  };
  const score1Ranks = rankByField("score_1");
  const score2Ranks = rankByField("score_2");
  const score1Label = scoreMeta.score_1_subject || "成績一";
  const score2Label = scoreMeta.score_2_subject || "成績二";
  const [historyDate, setHistoryDate] = React.useState("");
  const [historyGrade, setHistoryGrade] = React.useState("all");
  const [historyCourseId, setHistoryCourseId] = React.useState("");
  const [trendCourseId, setTrendCourseId] = React.useState("");
  const [trendStudentId, setTrendStudentId] = React.useState("");
  const [trendSubject, setTrendSubject] = React.useState(scoreSubjectOptions[0]);
  const [scoreExportStartDate, setScoreExportStartDate] = React.useState("");
  const [scoreExportEndDate, setScoreExportEndDate] = React.useState("");
  const [scoreExportGrade, setScoreExportGrade] = React.useState("all");
  const [scoreExportCourseId, setScoreExportCourseId] = React.useState("all");
  const [scorePanel, setScorePanel] = React.useState<"entry" | "today" | "history" | "trend">("entry");
  const allStudentMap = new Map<string, any>(allStudents.map((student: any) => [student.id, student]));
  const courseMap = new Map<string, any>(courses.map((course: any) => [course.id, course]));
  const scoreAverage = (records: any[], field: "score_1" | "score_2") => {
    const values = records
      .filter((score: any) => score[field] !== null && score[field] !== undefined && String(score[field]).trim() !== "")
      .map((score: any) => Number(score[field]))
      .filter((value: number) => Number.isFinite(value));
    if (values.length === 0) return "-";
    return (values.reduce((sum: number, value: number) => sum + value, 0) / values.length).toFixed(1);
  };
  const allHistoryRecords = (allScoreHistoryRecords.length > 0 ? allScoreHistoryRecords : scoreHistoryRecords) as any[];
  const historyDates = Array.from(new Set(allHistoryRecords.map((score: any) => String(score.exam_date || "")).filter(Boolean))).sort((a, b) => b.localeCompare(a));
  const effectiveHistoryDate = historyDates.includes(historyDate) ? historyDate : historyDates[0] || "";
  const coursesWithHistoryOnDate = courses.filter((course: any) =>
    allHistoryRecords.some((score: any) => score.course_id === course.id && score.exam_date === effectiveHistoryDate)
  );
  const historyGrades = Array.from(new Set(coursesWithHistoryOnDate.map((course: any) => course.grade).filter(Boolean))) as string[];
  const effectiveHistoryGrade = historyGrade === "all" || historyGrades.includes(historyGrade) ? historyGrade : "all";
  const historyCourseOptions = coursesWithHistoryOnDate.filter((course: any) =>
    effectiveHistoryGrade === "all" || course.grade === effectiveHistoryGrade
  );
  const effectiveHistoryCourseId = historyCourseOptions.some((course: any) => course.id === historyCourseId)
    ? historyCourseId
    : historyCourseOptions[0]?.id || "";
  const historyRecords = allHistoryRecords.filter((score: any) =>
    score.exam_date === effectiveHistoryDate && score.course_id === effectiveHistoryCourseId
  );

  const effectiveTrendCourseId = courses.some((course: any) => course.id === trendCourseId)
    ? trendCourseId
    : selectedCourseId || courses[0]?.id || "";
  const trendCourseRecords = allHistoryRecords.filter((score: any) => score.course_id === effectiveTrendCourseId);
  const trendCourseStudentIds = new Set(
    studentCourses.filter((relation: any) => relation.course_id === effectiveTrendCourseId).map((relation: any) => relation.student_id)
  );
  const trendCourseStudents = allStudents.filter((student: any) => trendCourseStudentIds.has(student.id));
  const effectiveTrendStudentId = trendCourseStudents.some((student: any) => student.id === trendStudentId)
    ? trendStudentId
    : trendCourseStudents[0]?.id || "";
  const trendStudent = allStudentMap.get(effectiveTrendStudentId);
  const sortedHistoryAsc = [...trendCourseRecords].sort((a: any, b: any) => String(a.exam_date).localeCompare(String(b.exam_date)));
  const scoreDates = Array.from(new Set(sortedHistoryAsc.map((score: any) => score.exam_date))).filter(Boolean);
  const getScoreValue = (score: any, field: "score_1" | "score_2") => {
    if (score?.[field] === null || score?.[field] === undefined || String(score[field]).trim() === "") return null;
    const value = Number(score?.[field]);
    return Number.isFinite(value) ? value : null;
  };
  const scoreExportGrades = Array.from(new Set(courses.map((course: any) => course.grade).filter(Boolean))).sort((a: any, b: any) => String(a).localeCompare(String(b), "zh-Hant")) as string[];
  const effectiveScoreExportGrade = scoreExportGrade === "all" || scoreExportGrades.includes(scoreExportGrade) ? scoreExportGrade : "all";
  const scoreExportCourseOptions = courses.filter((course: any) => effectiveScoreExportGrade === "all" || course.grade === effectiveScoreExportGrade);
  const effectiveScoreExportCourseId = scoreExportCourseId === "all" || scoreExportCourseOptions.some((course: any) => course.id === scoreExportCourseId)
    ? scoreExportCourseId
    : "all";
  const defaultScoreExportEndDate = historyDates[0] || "";
  const effectiveScoreExportEndDate = scoreExportEndDate || defaultScoreExportEndDate;
  const effectiveScoreExportStartDate = scoreExportStartDate || effectiveScoreExportEndDate;
  const normalizedScoreExportStartDate = effectiveScoreExportStartDate && effectiveScoreExportEndDate && effectiveScoreExportStartDate > effectiveScoreExportEndDate
    ? effectiveScoreExportEndDate
    : effectiveScoreExportStartDate;
  const normalizedScoreExportEndDate = effectiveScoreExportStartDate && effectiveScoreExportEndDate && effectiveScoreExportStartDate > effectiveScoreExportEndDate
    ? effectiveScoreExportStartDate
    : effectiveScoreExportEndDate;
  const scoreExportRecords = allHistoryRecords.filter((score: any) => {
    const examDate = String(score.exam_date || "");
    if (!examDate || !normalizedScoreExportStartDate || !normalizedScoreExportEndDate) return false;
    if (examDate < normalizedScoreExportStartDate || examDate > normalizedScoreExportEndDate) return false;
    const course = courseMap.get(score.course_id);
    if (!course) return false;
    if (effectiveScoreExportGrade !== "all" && course.grade !== effectiveScoreExportGrade) return false;
    if (effectiveScoreExportCourseId !== "all" && score.course_id !== effectiveScoreExportCourseId) return false;
    return true;
  });
  const scoreExportEntries = scoreExportRecords.flatMap((score: any) => {
    const course = courseMap.get(score.course_id);
    const student = allStudentMap.get(score.student_id);
    return ([
      { field: "score_1" as const, subject: normalizeScoreSubject(score.score_1_subject), scope: score.score_1_scope || "" },
      { field: "score_2" as const, subject: normalizeScoreSubject(score.score_2_subject), scope: score.score_2_scope || "" },
    ]).map((item) => {
      const value = getScoreValue(score, item.field);
      if (value === null) return null;
      return {
        date: String(score.exam_date || ""),
        grade: course?.grade || "",
        courseId: score.course_id,
        courseName: course?.name || "未知課程",
        studentName: student?.name || "未知學生",
        subject: item.subject,
        scope: item.scope,
        value,
        groupKey: [score.exam_date, score.course_id, item.subject, item.scope].join("::"),
      };
    }).filter(Boolean);
  }) as any[];
  const scoreExportGroups = scoreExportEntries.reduce((map: Map<string, any[]>, entry: any) => {
    const group = map.get(entry.groupKey) || [];
    group.push(entry);
    map.set(entry.groupKey, group);
    return map;
  }, new Map<string, any[]>());
  const scoreExportRows = scoreExportEntries.map((entry: any) => {
    const group = scoreExportGroups.get(entry.groupKey) || [];
    const values = group.map((item: any) => item.value).filter((value: number) => Number.isFinite(value));
    const averageValue = values.length > 0 ? values.reduce((sum: number, value: number) => sum + value, 0) / values.length : null;
    const sortedValues = [...values].sort((a: number, b: number) => b - a);
    const rank = sortedValues.findIndex((value: number) => value === entry.value) + 1;
    return { ...entry, average: averageValue, rank };
  }).sort((a: any, b: any) => (
    a.date.localeCompare(b.date)
    || String(a.grade).localeCompare(String(b.grade), "zh-Hant")
    || String(a.courseName).localeCompare(String(b.courseName), "zh-Hant")
    || String(a.subject).localeCompare(String(b.subject), "zh-Hant")
    || String(a.studentName).localeCompare(String(b.studentName), "zh-Hant")
  ));
  const downloadScoreRangeCSV = () => {
    if (scoreExportRows.length === 0) {
      alert("目前篩選條件沒有可匯出的成績。");
      return;
    }
    const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const excelTextCell = (value: unknown) => {
      const text = String(value ?? "");
      if (!text) return "";
      return `"=""${text.replace(/"/g, '""""')}"""`;
    };
    const header = ["日期", "年級", "課程", "學生姓名", "科目", "範圍", "分數", "班平均", "班排名"];
    const rows = scoreExportRows.map((row: any) => [
      excelTextCell(row.date),
      csvCell(row.grade),
      csvCell(row.courseName),
      csvCell(row.studentName),
      csvCell(row.subject),
      excelTextCell(row.scope),
      csvCell(row.value),
      csvCell(row.average === null ? "" : row.average.toFixed(1)),
      csvCell(row.rank ? `第 ${row.rank} 名` : ""),
    ].join(","));
    const csv = `\uFEFF${header.join(",")}\n${rows.join("\n")}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `成績區間匯出_${normalizedScoreExportStartDate}_${normalizedScoreExportEndDate}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const formatDateInput = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const setScoreExportPreset = (preset: "week" | "month" | "all") => {
    if (preset === "all") {
      setScoreExportStartDate(historyDates[historyDates.length - 1] || "");
      setScoreExportEndDate(historyDates[0] || "");
      return;
    }
    const base = effectiveScoreExportEndDate || historyDates[0] || formatDateInput(new Date());
    const end = new Date(`${base}T00:00:00`);
    const start = new Date(end);
    if (preset === "week") {
      const weekday = end.getDay();
      start.setDate(end.getDate() - (weekday === 0 ? 6 : weekday - 1));
    } else {
      start.setDate(1);
    }
    setScoreExportStartDate(formatDateInput(start));
    setScoreExportEndDate(formatDateInput(end));
  };
  const averageNumber = (values: number[]) => values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const scoreEntries = sortedHistoryAsc.flatMap((score: any) => {
    const entries = [
      { field: "score_1" as const, subject: normalizeScoreSubject(score.score_1_subject) },
      { field: "score_2" as const, subject: normalizeScoreSubject(score.score_2_subject) },
    ];
    return entries
      .map(({ field, subject }) => ({
        date: score.exam_date,
        studentId: score.student_id,
        subject,
        value: getScoreValue(score, field),
      }))
      .filter((entry): entry is { date: string; studentId: string; subject: string; value: number } => Boolean(entry.date) && entry.value !== null);
  });
  const availableTrendSubjects = scoreSubjectOptions.filter((subject) => scoreEntries.some((entry) => entry.subject === subject));
  const effectiveTrendSubject = availableTrendSubjects.includes(trendSubject)
    ? trendSubject
    : availableTrendSubjects[0] || scoreSubjectOptions[0];
  const buildSubjectClassTrend = (subject: string) => scoreDates.map((date: string) => {
    const values = scoreEntries
      .filter((entry) => entry.date === date && entry.subject === subject)
      .map((entry) => entry.value);
    return { date, value: averageNumber(values) };
  }).filter((point: any): point is { date: string; value: number } => point.value !== null);
  const buildSubjectStudentTrend = (subject: string) => scoreEntries
    .filter((entry) => entry.studentId === effectiveTrendStudentId && entry.subject === subject)
    .map((entry) => ({ date: entry.date, value: entry.value }));
  const buildSubjectMovementRows = (subject: string) => trendCourseStudents.map((student: any) => {
    const records = scoreEntries
      .filter((entry) => entry.studentId === student.id && entry.subject === subject)
      .map((entry) => ({ date: entry.date, value: entry.value }));
    if (records.length < 2) return null;
    const previous = records[records.length - 2];
    const latest = records[records.length - 1];
    return { student, previous, latest, diff: Number((latest.value - previous.value).toFixed(1)) };
  }).filter(Boolean).sort((a: any, b: any) => b.diff - a.diff);
  const subjectClassTrend = buildSubjectClassTrend(effectiveTrendSubject);
  const subjectStudentTrend = buildSubjectStudentTrend(effectiveTrendSubject);
  const subjectMovementRows = buildSubjectMovementRows(effectiveTrendSubject);
  const getImprovedRows = (rows: any[]) => rows.filter((row: any) => row.diff > 0).slice(0, 5);
  const getDeclinedRows = (rows: any[]) => [...rows].filter((row: any) => row.diff < 0).sort((a: any, b: any) => a.diff - b.diff).slice(0, 5);
  const renderTrendChart = (points: { date: string; value: number }[], tone: "blue" | "emerald") => {
    if (points.length < 2) {
      return <div className="flex h-56 items-center justify-center rounded-3xl border border-dashed border-slate-200 text-sm font-bold text-slate-400">至少需要兩筆歷史成績才會形成趨勢。</div>;
    }
    const width = 680;
    const height = 220;
    const padding = 28;
    const values = points.map((point) => point.value);
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 100);
    const range = Math.max(max - min, 1);
    const coordinates = points.map((point, index) => {
      const x = padding + (index / Math.max(points.length - 1, 1)) * (width - padding * 2);
      const y = height - padding - ((point.value - min) / range) * (height - padding * 2);
      return { ...point, x, y };
    });
    const stroke = tone === "blue" ? "#2563eb" : "#059669";
    const fill = tone === "blue" ? "#dbeafe" : "#d1fae5";

    return (
      <div className="overflow-x-auto rounded-3xl border border-slate-100 bg-white p-4">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-56 min-w-[520px]">
          {[0, 25, 50, 75, 100].map((mark) => {
            const y = height - padding - ((mark - min) / range) * (height - padding * 2);
            if (y < padding || y > height - padding) return null;
            return (
              <g key={mark}>
                <line x1={padding} x2={width - padding} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x="4" y={y + 4} className="fill-slate-400 text-[10px] font-bold">{mark}</text>
              </g>
            );
          })}
          <polyline
            points={coordinates.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke={stroke}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coordinates.map((point) => (
            <g key={`${point.date}-${point.value}`}>
              <circle cx={point.x} cy={point.y} r="6" fill={fill} stroke={stroke} strokeWidth="3" />
              <text x={point.x} y={point.y - 12} textAnchor="middle" className="fill-slate-700 text-[11px] font-black">{point.value.toFixed(1)}</text>
              <text x={point.x} y={height - 6} textAnchor="middle" className="fill-slate-400 text-[10px] font-bold">{String(point.date).slice(5)}</text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <>
      <div className="app-card space-y-4 p-5">
        {mode === "scores" ? (
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-amber-500">Junior</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">{tx("成績管理", "Score Management")}</h3>
          </div>
        ) : (
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-amber-500">Junior</p>
            <label className="mb-2 mt-1 block text-xl font-black text-slate-950">
              {tx("今日課程", "Today's Class")} <span className="text-sm text-slate-400">{weekdayLabel(dayOfWeek)}</span>
            </label>
            <select value={selectedCourseId} onChange={(e) => { setSelectedCourseId(e.target.value); setSelectedIds([]); }} className="app-input px-4 py-3 text-lg font-black focus:border-amber-400">
              {todaysCourses.length > 0 ? (
                <optgroup label={`${tx("今日課程", "Today's Class")} - ${weekdayLabel(dayOfWeek)}`}>
                  {todaysCourses.map((c: any) => <option key={c.id} value={c.id}>{c.name} ({weekdayLabel(c.day_of_week)})</option>)}
                </optgroup>
              ) : <option value="">{tx("今日無排定課程", "No class scheduled today")} - {weekdayLabel(dayOfWeek)}</option>}
            </select>
          </div>
        )}
        {mode === "scores" && (
          <>
            <div className="grid gap-2 rounded-2xl bg-slate-100 p-1 md:grid-cols-4">
              <button onClick={() => setScorePanel("entry")} className={`rounded-xl py-3 text-sm font-black transition-all ${scorePanel === "entry" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>成績課程</button>
              <button onClick={() => setScorePanel("today")} className={`rounded-xl py-3 text-sm font-black transition-all ${scorePanel === "today" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>今日成績紀錄</button>
              <button onClick={() => setScorePanel("history")} className={`rounded-xl py-3 text-sm font-black transition-all ${scorePanel === "history" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>歷史成績紀錄</button>
              <button onClick={() => setScorePanel("trend")} className={`rounded-xl py-3 text-sm font-black transition-all ${scorePanel === "trend" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>成績趨勢</button>
            </div>
            {(scorePanel === "entry" || scorePanel === "today") && <div>
              <label className="mb-2 block text-sm font-black text-slate-500">
                選擇班級課程 <span className="text-xs text-slate-400">{weekdayLabel(dayOfWeek)}</span>
              </label>
              <select value={selectedCourseId} onChange={(e) => { setSelectedCourseId(e.target.value); setSelectedIds([]); }} className="app-input px-4 py-3 text-lg font-black focus:border-amber-400">
                {todaysCourses.length > 0 ? (
                  <optgroup label={`今日課程 - ${weekdayLabel(dayOfWeek)}`}>
                    {todaysCourses.map((c: any) => <option key={c.id} value={c.id}>{c.name} ({weekdayLabel(c.day_of_week)})</option>)}
                  </optgroup>
                ) : <option value="">今日無排定課程 - {weekdayLabel(dayOfWeek)}</option>}
              </select>
            </div>}
          </>
        )}
        {mode === "mixed" && <div className="flex gap-2 rounded-2xl bg-slate-100 p-1">
          <button onClick={() => setJuniorTab("attendance")} className={`flex-1 rounded-xl py-3 text-sm font-black transition-all ${juniorTab === "attendance" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{tx("點名清單", "Attendance")}</button>
          <button onClick={() => setJuniorTab("grading")} className={`flex-1 rounded-xl py-3 text-sm font-black transition-all ${juniorTab === "grading" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>{tx("成績登錄", "Scores")}</button>
        </div>}
      </div>

      {juniorTab === "attendance" && selectedCourseId && (
        <CourseProgressPanel key={selectedCourseId} courseId={selectedCourseId} courseName={selectedCourse?.name || ""} language={teacherLanguage} />
      )}

      {loading ? <div className="py-20 text-center font-bold text-slate-400 animate-pulse">{tx("資料同步中...", "Syncing data...")}</div> : (
        <>
          {/* 國中 - 點名模式 */}
          {juniorTab === "attendance" && (
            <div className="space-y-4">
              {courseStudents.length === 0 ? (
                <div className="rounded-3xl border-2 border-dashed border-slate-200 py-10 text-center font-bold text-slate-400">{tx("此課程目前無綁定學生", "No students are assigned to this class")}<br /><span className="text-xs">{tx("請至課程排課綁定學生名冊", "Assign students in Course Schedule")}</span></div>
              ) : (
                <>
                  <div className="app-card p-5">
                    <h3 className="mb-4 flex items-center gap-2 text-lg font-black text-slate-800">{tx("待簽到", "Waiting")} <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs text-amber-700">{j_pending.length}</span></h3>
                    <div className="space-y-3">
                      {j_pending.map((s: any) => {
                        const isChecked = selectedIds.includes(s.id);
                        return (
                          <label key={s.id} className={`flex cursor-pointer items-center justify-between rounded-2xl border p-4 transition-all ${isChecked ? "border-amber-500 bg-amber-50" : "border-slate-200 bg-white hover:border-amber-200 hover:bg-amber-50/40"}`}>
                            <span className="text-lg font-black text-slate-700">{displayName(s)}</span>
                            <div className={`w-6 h-6 rounded-md flex items-center justify-center border-2 transition-all ${isChecked ? "bg-amber-500 border-amber-500 text-white" : "border-slate-300"}`}>{isChecked && "✓"}</div>
                            <input type="checkbox" className="hidden" checked={isChecked} onChange={() => toggleSelection(s.id)} />
                          </label>
                        );
                      })}
                      <div className={`mt-2 grid gap-2 ${handleBatchLeave ? "md:grid-cols-2" : ""}`}>
                        <button onClick={() => handleBatchArrive(selectedCourseId)} disabled={selectedIds.length === 0} className={`w-full rounded-2xl py-4 font-black text-white transition-all ${selectedIds.length > 0 ? "bg-amber-500 shadow-lg shadow-amber-100 active:scale-95" : "bg-slate-300"}`}>{tx("批次確認到班", "Confirm Check-in")} ({selectedIds.length})</button>
                        {handleBatchLeave && (
                          <button onClick={() => handleBatchLeave?.(selectedCourseId)} disabled={selectedIds.length === 0 || !selectedCourseId} className={`w-full rounded-2xl py-4 font-black transition-all ${selectedIds.length > 0 && selectedCourseId ? "bg-rose-100 text-rose-700 hover:bg-rose-200 active:scale-95" : "bg-slate-100 text-slate-300"}`}>{tx("本課請假", "Excuse This Class")} ({selectedIds.length})</button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-3xl border border-slate-200 bg-slate-100 p-5">
                    <h3 className="mb-4 flex items-center gap-2 text-lg font-black text-slate-600">{tx("上課中", "In Class")} <span className="rounded-md bg-white px-2 py-0.5 text-xs text-slate-600">{j_arrived.length}</span></h3>
                    <div className="flex flex-wrap gap-2 mb-4">
                      {j_arrived.map((s: any) => (
                        <span key={s.id} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-600 shadow-sm">
                          {displayName(s)}
                          <button type="button" onClick={() => cancelArrive?.(s.id, selectedCourseId)} className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-black text-slate-500 hover:bg-slate-200">
                            {tx("取消簽到", "Undo")}
                          </button>
                        </span>
                      ))}
                      {j_arrived.length === 0 && <span className="text-sm text-slate-400">{tx("尚無人到班", "No one has checked in")}</span>}
                    </div>
                    <button onClick={handleBulkLeaveJunior} disabled={j_arrived.length === 0} className={`mt-2 w-full rounded-2xl py-4 font-black text-white transition-all ${j_arrived.length > 0 ? "bg-slate-900 shadow-lg hover:bg-slate-800 active:scale-95" : "bg-slate-300"}`}>{tx("全班統一離班下課", "Dismiss Checked-in Students")}</button>
                  </div>
                  {(j_left.length > 0 || j_leave.length > 0 || j_pre_leave.length > 0) && (
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {j_left.length > 0 && <div className="bg-white p-4 rounded-2xl border border-slate-100">
                        <p className="text-xs font-bold text-slate-400 mb-2">{tx("已離班", "Departed")}</p>
                        <p className="font-black text-slate-600">{j_left.length} {tx("人", "student(s)")}</p>
                        <div className="mt-2 grid gap-2">{j_left.map((s: any) => <UndoDepartureButton key={s.id} name={displayName(s)} english={teacherLanguage === "en"} onUndo={() => cancelDeparture(s.id, selectedCourseId)} />)}</div>
                      </div>}
                      {j_leave.length > 0 && <div className="bg-white p-4 rounded-2xl border border-red-100">
                        <p className="text-xs font-bold text-red-400 mb-2">{tx("今日請假", "Absent Today")}</p>
                        <p className="font-black text-red-500">{j_leave.length} {tx("人", "student(s)")}</p>
                        {j_leave.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {j_leave.map((s: any) => (
                              <span key={s.id} className="inline-flex items-center gap-2 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-black text-red-500">
                                {displayName(s)}
                                <span>{allDayLeaveIds.has(s.id) ? tx("全天", "All day") : tx("本課", "This class")}</span>
                                {cancelLeave && (
                                  <button type="button" onClick={() => cancelLeave?.(s.id, selectedCourseId)} className="rounded-md bg-white px-2 py-0.5 text-[11px] font-black text-red-500 hover:bg-red-100">
                                    {tx("取消", "Cancel")}
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>}
                      {j_pre_leave.length > 0 && <div className="rounded-2xl border border-violet-100 bg-violet-50 p-4">
                        <p className="mb-2 text-xs font-bold text-violet-500">{tx("已預先請假", "Scheduled Absence")}</p>
                        <p className="font-black text-violet-600">{j_pre_leave.length} {tx("人", "student(s)")}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {j_pre_leave.map((s: any) => (
                            <span key={s.id} className="inline-flex items-center gap-2 rounded-lg bg-white px-2.5 py-1 text-xs font-black text-violet-600">
                              {displayName(s)}
                              {cancelLeave && (
                                <button type="button" onClick={() => cancelLeave?.(s.id, selectedCourseId)} className="rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-black text-violet-600 hover:bg-violet-100">
                                  {tx("取消", "Cancel")}
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 國中 - 成績登錄模式 */}
          {juniorTab === "grading" && (
            <div className="space-y-4">
            {(mode !== "scores" || scorePanel === "entry") && (
            <div className="app-card p-5">
              <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-amber-500">Scores</p>
                  <h3 className="mt-1 font-black text-slate-900">今日成績登錄</h3>
                </div>
                <button onClick={exportToCSV} className="rounded-xl bg-green-100 px-4 py-2 text-sm font-black text-green-700 transition hover:bg-green-200">匯出 CSV</button>
              </div>
              <div className="mb-6 grid gap-4 rounded-2xl border border-amber-100 bg-amber-50/60 p-4 md:grid-cols-2">
                <div className="space-y-3">
                  <p className="text-xs font-black uppercase tracking-widest text-amber-600">成績一設定</p>
                  <select
                    value={scoreMeta.score_1_subject || ""}
                    onChange={(event) => handleScoreMetaChange?.("score_1_subject", event.target.value)}
                    className="app-input px-4 py-3 text-sm font-bold"
                  >
                    <option value="">選擇科目</option>
                    {scoreSubjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                  </select>
                  <input
                    value={scoreMeta.score_1_scope || ""}
                    onChange={(event) => handleScoreMetaChange?.("score_1_scope", event.target.value)}
                    placeholder="範圍，例如：L1-L3、一次方程式"
                    className="app-input px-4 py-3 text-sm font-bold"
                  />
                </div>
                <div className="space-y-3">
                  <p className="text-xs font-black uppercase tracking-widest text-amber-600">成績二設定</p>
                  <select
                    value={scoreMeta.score_2_subject || ""}
                    onChange={(event) => handleScoreMetaChange?.("score_2_subject", event.target.value)}
                    className="app-input px-4 py-3 text-sm font-bold"
                  >
                    <option value="">選擇科目</option>
                    {scoreSubjectOptions.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                  </select>
                  <input
                    value={scoreMeta.score_2_scope || ""}
                    onChange={(event) => handleScoreMetaChange?.("score_2_scope", event.target.value)}
                    placeholder="範圍，例如：段考複習、B2 U4"
                    className="app-input px-4 py-3 text-sm font-bold"
                  />
                </div>
              </div>
              <div className="mb-6 space-y-4">
                {courseStudents.map((s: any) => (
                  <div key={s.id} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                    <span className="mb-3 block font-black text-slate-700">{displayName(s)}</span>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="number" placeholder={score1Label} value={currentScores[s.id]?.score_1 || ""} onChange={(e) => handleScoreChange(s.id, "score_1", e.target.value)} className="app-input px-3 py-2 text-center font-bold focus:border-amber-400" />
                      <input type="number" placeholder={score2Label} value={currentScores[s.id]?.score_2 || ""} onChange={(e) => handleScoreChange(s.id, "score_2", e.target.value)} className="app-input px-3 py-2 text-center font-bold focus:border-amber-400" />
                    </div>
                  </div>
                ))}
                {courseStudents.length === 0 && <p className="text-center text-slate-400 py-4 font-bold">此課程無學生</p>}
              </div>
              <button onClick={saveScores} disabled={courseStudents.length === 0} className="w-full rounded-2xl bg-amber-500 py-4 font-black text-white shadow-lg shadow-amber-100 transition-all active:scale-95 disabled:bg-slate-300 disabled:shadow-none">儲存今日成績</button>
            </div>
            )}

            {(mode !== "scores" || scorePanel === "today") && (
            <div className="app-card overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                  <div>
                    <p className="text-xs font-black uppercase tracking-widest text-blue-500">Score Records</p>
                    <h3 className="mt-1 text-xl font-black text-slate-950">今日成績紀錄</h3>
                    <p className="mt-1 text-sm font-bold text-slate-500">儲存後自動計算班級平均與排名。</p>
                  </div>
                  <div className="flex flex-col gap-2 md:flex-row md:items-center">
                    <div className="grid grid-cols-2 gap-2 text-center">
                      <div className="rounded-2xl bg-blue-50 px-4 py-3">
                        <p className="text-xs font-black text-blue-500">{score1Label}平均</p>
                        <p className="mt-1 text-xl font-black text-blue-700">{average("score_1")}</p>
                      </div>
                      <div className="rounded-2xl bg-emerald-50 px-4 py-3">
                        <p className="text-xs font-black text-emerald-600">{score2Label}平均</p>
                        <p className="mt-1 text-xl font-black text-emerald-700">{average("score_2")}</p>
                      </div>
                    </div>
                    <button
                      onClick={sendScoreNotifications}
                      disabled={scoreRecords.length === 0}
                      className="rounded-2xl bg-blue-600 px-5 py-3 text-sm font-black text-white shadow-lg shadow-blue-100 transition hover:bg-blue-700 disabled:bg-slate-300 disabled:shadow-none"
                    >
                      發送成績通知
                    </button>
                  </div>
                </div>
              </div>

              {scoreRecords.length === 0 ? (
                <div className="p-10 text-center text-sm font-bold text-slate-400">今天尚未儲存成績。</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left">
                    <thead>
                      <tr className="border-b border-slate-100 bg-white text-xs uppercase tracking-widest text-slate-400">
                        <th className="px-5 py-4 font-black">學生</th>
                        <th className="px-5 py-4 font-black">{score1Label}</th>
                        <th className="px-5 py-4 font-black">排名一</th>
                        <th className="px-5 py-4 font-black">{score2Label}</th>
                        <th className="px-5 py-4 font-black">排名二</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {courseStudents.map((student: any) => {
                        const score: any = scoreMap.get(student.id);
                        if (!score) return null;
                        const score1 = Number(score.score_1);
                        const score2 = Number(score.score_2);

                        return (
                          <tr key={student.id} className="hover:bg-blue-50/40">
                            <td className="px-5 py-4 font-black text-slate-800">{displayName(student)}</td>
                            <td className="px-5 py-4 font-bold text-slate-700">{Number.isFinite(score1) ? score1 : "-"}</td>
                            <td className="px-5 py-4 font-bold text-blue-700">{score1Ranks.get(student.id) ? `第 ${score1Ranks.get(student.id)} 名` : "-"}</td>
                            <td className="px-5 py-4 font-bold text-slate-700">{Number.isFinite(score2) ? score2 : "-"}</td>
                            <td className="px-5 py-4 font-bold text-emerald-700">{score2Ranks.get(student.id) ? `第 ${score2Ranks.get(student.id)} 名` : "-"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            {(mode !== "scores" || scorePanel === "history") && (
            <div className="space-y-4">
              <div className="app-card overflow-hidden">
                <div className="border-b border-slate-100 bg-purple-50/60 p-5">
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    <div>
                      <p className="text-xs font-black uppercase tracking-widest text-purple-500">Export</p>
                      <h3 className="mt-1 text-xl font-black text-slate-950">匯出成績報表</h3>
                      <p className="mt-1 text-sm font-bold text-slate-500">最常用：選日期區間、年級、課程後匯出每科每人成績。</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setScoreExportPreset("week")} className="rounded-xl bg-white px-4 py-2 text-sm font-black text-purple-600 shadow-sm transition hover:bg-purple-100">本週</button>
                      <button type="button" onClick={() => setScoreExportPreset("month")} className="rounded-xl bg-white px-4 py-2 text-sm font-black text-purple-600 shadow-sm transition hover:bg-purple-100">本月</button>
                      <button type="button" onClick={() => setScoreExportPreset("all")} className="rounded-xl bg-white px-4 py-2 text-sm font-black text-purple-600 shadow-sm transition hover:bg-purple-100">全部紀錄</button>
                      <button
                        type="button"
                        onClick={downloadScoreRangeCSV}
                        disabled={scoreExportRows.length === 0}
                        className="rounded-xl bg-purple-600 px-5 py-2 text-sm font-black text-white shadow-lg shadow-purple-100 transition hover:bg-purple-700 disabled:bg-slate-300 disabled:shadow-none"
                      >
                        匯出 CSV ({scoreExportRows.length})
                      </button>
                    </div>
                  </div>
                </div>
                <div className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-4">
                  <label className="space-y-2 text-sm font-black text-slate-500">
                    <span>起始日期</span>
                    <input type="date" value={effectiveScoreExportStartDate} onChange={(event) => setScoreExportStartDate(event.target.value)} className="app-input px-4 py-3 font-black" />
                  </label>
                  <label className="space-y-2 text-sm font-black text-slate-500">
                    <span>結束日期</span>
                    <input type="date" value={effectiveScoreExportEndDate} onChange={(event) => setScoreExportEndDate(event.target.value)} className="app-input px-4 py-3 font-black" />
                  </label>
                  <label className="space-y-2 text-sm font-black text-slate-500">
                    <span>年級</span>
                    <select value={effectiveScoreExportGrade} onChange={(event) => { setScoreExportGrade(event.target.value); setScoreExportCourseId("all"); }} className="app-input px-4 py-3 font-black">
                      <option value="all">全部年級</option>
                      {scoreExportGrades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                    </select>
                  </label>
                  <label className="space-y-2 text-sm font-black text-slate-500">
                    <span>課程</span>
                    <select value={effectiveScoreExportCourseId} onChange={(event) => setScoreExportCourseId(event.target.value)} className="app-input px-4 py-3 font-black">
                      <option value="all">全部課程</option>
                      {scoreExportCourseOptions.map((course: any) => (
                        <option key={course.id} value={course.id}>{course.grade || "未分級"} · {course.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="app-card overflow-hidden">
                <div className="border-b border-slate-100 bg-slate-50/70 p-5">
                  <div>
                    <p className="text-xs font-black uppercase tracking-widest text-purple-500">History</p>
                    <h3 className="mt-1 text-xl font-black text-slate-950">查看單次歷史成績</h3>
                    <p className="mt-1 text-sm font-bold text-slate-500">用來快速回看某一天某一班的成績，不影響上方報表匯出。</p>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    <label className="space-y-2 text-sm font-black text-slate-500">
                      <span>日期</span>
                      <select value={effectiveHistoryDate} onChange={(event) => { setHistoryDate(event.target.value); setHistoryCourseId(""); }} className="app-input px-4 py-3 font-black">
                        {historyDates.length === 0 ? <option value="">尚無歷史日期</option> : historyDates.map((date) => <option key={date} value={date}>{date}</option>)}
                      </select>
                    </label>
                    <label className="space-y-2 text-sm font-black text-slate-500">
                      <span>年級</span>
                      <select value={effectiveHistoryGrade} onChange={(event) => { setHistoryGrade(event.target.value); setHistoryCourseId(""); }} className="app-input px-4 py-3 font-black">
                        <option value="all">全部年級</option>
                        {historyGrades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                      </select>
                    </label>
                    <label className="space-y-2 text-sm font-black text-slate-500">
                      <span>課程</span>
                      <select value={effectiveHistoryCourseId} onChange={(event) => setHistoryCourseId(event.target.value)} className="app-input px-4 py-3 font-black">
                        {historyCourseOptions.length === 0 ? <option value="">此條件沒有成績</option> : historyCourseOptions.map((course: any) => (
                          <option key={course.id} value={course.id}>{course.grade || "未分級"} · {course.name}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {historyRecords.length === 0 ? (
                  <div className="p-10 text-center text-sm font-bold text-slate-400">這個日期與課程目前沒有成績紀錄。</div>
                ) : (
                  <div className="p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="font-black text-slate-900">共 {historyRecords.length} 位學生</p>
                      <div className="flex flex-wrap gap-2">
                        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700">{historyRecords[0]?.score_1_subject || "成績一"}平均 {scoreAverage(historyRecords, "score_1")}</span>
                        {historyRecords.some((score: any) => score.score_2 !== null && score.score_2 !== "") && (
                          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">{historyRecords[0]?.score_2_subject || "成績二"}平均 {scoreAverage(historyRecords, "score_2")}</span>
                        )}
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {historyRecords.map((score: any) => (
                        <div key={`${score.exam_date}-${score.course_id}-${score.student_id}`} className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                          <p className="font-black text-slate-900">{allStudentMap.get(score.student_id)?.name || "未知學生"}</p>
                          <div className="mt-3 space-y-2 text-sm font-bold text-slate-600">
                            {score.score_1 !== null && score.score_1 !== "" && <p>{score.score_1_subject || "科目一"}：{score.score_1} <span className="text-slate-400">{score.score_1_scope || ""}</span></p>}
                            {score.score_2 !== null && score.score_2 !== "" && <p>{score.score_2_subject || "科目二"}：{score.score_2} <span className="text-slate-400">{score.score_2_scope || ""}</span></p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            )}

            {mode === "scores" && scorePanel === "trend" && (
            <div className="space-y-4">
              <div className="app-card overflow-hidden">
                <div className="border-b border-slate-100 bg-slate-50/70 p-5">
                  <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                    <div>
                      <p className="text-xs font-black uppercase tracking-widest text-blue-500">Trend</p>
                      <h3 className="mt-1 text-xl font-black text-slate-950">成績趨勢</h3>
                      <p className="mt-1 text-sm font-bold text-slate-500">依照每次登錄時選擇的科目分開分析，避免不同科目混在一起。</p>
                    </div>
                    <div className="grid gap-2 md:grid-cols-3">
                      <label className="space-y-1 text-xs font-black text-slate-500">
                        <span>課程</span>
                        <select value={effectiveTrendCourseId} onChange={(event) => { setTrendCourseId(event.target.value); setTrendStudentId(""); }} className="app-input px-4 py-3 text-sm font-black">
                          {courses.map((course: any) => <option key={course.id} value={course.id}>{course.grade || "未分級"} · {course.name}</option>)}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-black text-slate-500">
                        <span>學生</span>
                        <select value={effectiveTrendStudentId} onChange={(event) => setTrendStudentId(event.target.value)} className="app-input px-4 py-3 text-sm font-black">
                          {trendCourseStudents.length === 0 && <option value="">此課程沒有學生</option>}
                          {trendCourseStudents.map((student: any) => <option key={student.id} value={student.id}>{displayName(student)}</option>)}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-black text-slate-500">
                        <span>科目</span>
                        <select value={effectiveTrendSubject} onChange={(event) => setTrendSubject(event.target.value)} className="app-input px-4 py-3 text-sm font-black">
                          {(availableTrendSubjects.length > 0 ? availableTrendSubjects : scoreSubjectOptions).map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 p-5 xl:grid-cols-2">
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="font-black text-slate-900">{trendStudent ? displayName(trendStudent) : tx("學生", "Student")} {effectiveTrendSubject}{tx("趨勢", " Trend")}</h4>
                      <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700">{subjectStudentTrend.length} 筆</span>
                    </div>
                    {renderTrendChart(subjectStudentTrend as any, "blue")}
                  </div>
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h4 className="font-black text-slate-900">{effectiveTrendSubject}班級平均</h4>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">{subjectClassTrend.length} 次</span>
                    </div>
                    {renderTrendChart(subjectClassTrend as any, "emerald")}
                  </div>
                </div>
              </div>

              {(() => {
                const improvedRows = getImprovedRows(subjectMovementRows as any[]);
                const declinedRows = getDeclinedRows(subjectMovementRows as any[]);
                return (
              <div className="grid gap-4 xl:grid-cols-2">
                <div className="app-card p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-black uppercase tracking-widest text-emerald-500">Improved</p>
                      <h3 className="mt-1 text-xl font-black text-slate-950">{effectiveTrendSubject} 最近進步</h3>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">{improvedRows.length} 人</span>
                  </div>
                  <div className="space-y-2">
                    {improvedRows.length === 0 ? <p className="rounded-2xl bg-slate-50 py-8 text-center text-sm font-bold text-slate-400">目前沒有足夠資料或尚無進步名單。</p> : improvedRows.map((row: any) => (
                      <div key={row.student.id} className="flex items-center justify-between rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                        <div>
                          <p className="font-black text-slate-950">{displayName(row.student)}</p>
                          <p className="mt-1 text-xs font-bold text-slate-500">{row.previous.date} {row.previous.value.toFixed(1)} → {row.latest.date} {row.latest.value.toFixed(1)}</p>
                        </div>
                        <span className="rounded-full bg-white px-3 py-1 text-sm font-black text-emerald-700">+{row.diff}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="app-card p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-black uppercase tracking-widest text-red-500">Declined</p>
                      <h3 className="mt-1 text-xl font-black text-slate-950">{effectiveTrendSubject} 最近退步</h3>
                    </div>
                    <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-black text-red-600">{declinedRows.length} 人</span>
                  </div>
                  <div className="space-y-2">
                    {declinedRows.length === 0 ? <p className="rounded-2xl bg-slate-50 py-8 text-center text-sm font-bold text-slate-400">目前沒有足夠資料或尚無退步名單。</p> : declinedRows.map((row: any) => (
                      <div key={row.student.id} className="flex items-center justify-between rounded-2xl border border-red-100 bg-red-50/70 p-4">
                        <div>
                          <p className="font-black text-slate-950">{displayName(row.student)}</p>
                          <p className="mt-1 text-xs font-bold text-slate-500">{row.previous.date} {row.previous.value.toFixed(1)} → {row.latest.date} {row.latest.value.toFixed(1)}</p>
                        </div>
                        <span className="rounded-full bg-white px-3 py-1 text-sm font-black text-red-600">{row.diff}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
                );
              })()}
            </div>
            )}
            </div>
          )}
        </>
      )}
    </>
  );
}

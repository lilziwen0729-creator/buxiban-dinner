"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import QuickAdminTaskForm, { type QuickAdminTaskDraft } from "@/components/admin/QuickAdminTaskForm";
import { getToday } from "@/lib/date";
import { downloadTaskCalendar } from "@/lib/calendar";
import { logOperation } from "@/lib/operationLog";
import { supabase } from "@/lib/supabase";
import { isAllDayLeaveRecord } from "@/lib/leaveScope";
import { isStudentExpectedOnDate, type AttendanceScheduleMode } from "@/lib/attendanceSchedule";

type Student = {
  id: string;
  name: string;
  grade?: string | null;
  enrollment_status?: string;
  balance?: number | null;
  student_phone?: string | null;
  fixed_days_off?: string[] | number[] | null;
  auto_order?: boolean | null;
  attendance_schedule_mode?: AttendanceScheduleMode | null;
  attendance_schedule_days?: number[] | null;
  student_parent_relations?: {
    parents?: { line_user_id?: string | null; phone?: string | null } | { line_user_id?: string | null; phone?: string | null }[] | null;
  }[];
};

type Order = {
  id: string;
  student_id: string;
  received: boolean;
  charged: boolean;
  meal_id: string | null;
};

type AttendanceLog = {
  id: string;
  student_id: string;
  status: string;
  course_id: string | null;
};

type LeaveRecord = {
  student_id: string;
  source: string | null;
  reason: string | null;
  metadata?: { source?: string; [key: string]: unknown } | null;
};

type AutomationRun = {
  id: string;
  job_name: string;
  run_date: string;
  status: string;
  total: number;
  success_count: number;
  skipped_count: number;
  failed_count: number;
  message: string | null;
  created_at: string;
};

type AdminTask = {
  id: string;
  task_date: string;
  task_time: string;
  task_type: string;
  title: string;
  note: string | null;
  student_id: string | null;
  student_name: string | null;
  grade: string | null;
  status: string;
};

type TransportSchedule = {
  id: string;
  schedule_type?: "daily_range" | "weekly" | "temporary" | null;
  schedule_date?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  weekday: number;
  weekdays?: number[] | null;
  transport_time: string;
  direction: "inbound" | "outbound";
  student_id: string;
  student_name: string;
  grade: string | null;
  contact_phone?: string | null;
  location: string | null;
  note: string | null;
  is_active: boolean;
};

type TransportCancellation = {
  schedule_id: string;
};

type DashboardOrder = Order & {
  student?: Student;
};

const primaryGrades = new Set(["幼兒", "大班", "小一", "小二", "小三", "小四", "小五", "小六"]);
const getDivision = (grade?: string | null) => primaryGrades.has(grade || "") ? "primary" : "junior";
const gradeOrder = ["小一", "小二", "小三", "小四", "小五", "小六", "國一", "國二", "國三"];
const compareStudentsByGrade = (a: Student, b: Student) => {
  const aRank = gradeOrder.indexOf(a.grade || "");
  const bRank = gradeOrder.indexOf(b.grade || "");
  const normalizedARank = aRank === -1 ? gradeOrder.length : aRank;
  const normalizedBRank = bRank === -1 ? gradeOrder.length : bRank;

  return normalizedARank - normalizedBRank || a.name.localeCompare(b.name, "zh-TW");
};
const divisionLabel: Record<"primary" | "junior", string> = {
  primary: "國小",
  junior: "國中",
};
const formatCurrency = (value: number) =>
  `$${Math.round(value).toLocaleString("zh-TW")}`;
const adminTaskFields = "id, task_date, task_time, task_type, title, note, student_id, student_name, grade, status";
const taskPreviewLimit = 8;

export default function DashboardTab() {
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [orders, setOrders] = useState<DashboardOrder[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [leaveRecords, setLeaveRecords] = useState<LeaveRecord[]>([]);
  const [examStudyCourseIds, setExamStudyCourseIds] = useState<Set<string>>(new Set());
  const [automationRuns, setAutomationRuns] = useState<AutomationRun[]>([]);
  const [adminTasks, setAdminTasks] = useState<AdminTask[]>([]);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskNotice, setQuickTaskNotice] = useState("");
  const [showAllTasks, setShowAllTasks] = useState(false);
  const quickTaskButton = useRef<HTMLButtonElement>(null);
  const taskRevision = useRef(0);
  const [transportSchedules, setTransportSchedules] = useState<TransportSchedule[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    const today = getToday();
    const todayWeekday = new Date(`${today}T00:00:00+08:00`).getDay();
    const taskRevisionAtFetch = taskRevision.current;

    try {
      const [studentsRes, ordersRes, attendanceRes, leaveRecordsRes, automationRes, tasksRes, transportRes, transportCancelRes, studyRes] = await Promise.all([
        supabase
          .from("students")
          .select("id, name, grade, balance, student_phone, fixed_days_off, auto_order, enrollment_status, attendance_schedule_mode, attendance_schedule_days, student_parent_relations ( parents ( phone, line_user_id ) )")
          .order("grade"),
        supabase
          .from("orders")
          .select("id, student_id, received, charged, meal_id")
          .or("cancelled.eq.false,cancelled.is.null")
          .eq("order_date", today),
        supabase
          .from("attendance_logs")
          .select("id, student_id, status, course_id")
          .eq("date", today),
        supabase
          .from("leave_records")
          .select("student_id, source, reason, metadata")
          .eq("leave_date", today),
        supabase
          .from("automation_runs")
          .select("id, job_name, run_date, status, total, success_count, skipped_count, failed_count, message, created_at")
          .eq("run_date", today)
          .order("created_at", { ascending: false }),
        supabase
          .from("admin_tasks")
          .select(adminTaskFields)
          .eq("task_date", today)
          .order("task_time", { ascending: true }),
        supabase
          .from("transport_schedules")
          .select("id, schedule_type, schedule_date, start_date, end_date, weekday, weekdays, transport_time, direction, student_id, student_name, grade, contact_phone, location, note, is_active")
          .eq("is_active", true)
          .order("transport_time", { ascending: true }),
        supabase
          .from("transport_cancellations")
          .select("schedule_id")
          .eq("cancel_date", today),
        supabase.from("courses").select("id").eq("course_category", "primary_exam_study").eq("start_date", today),
      ]);

      const fullStudentList = (studentsRes.data || []) as unknown as Student[];
      const studentList = fullStudentList
        .filter((student) => (student.enrollment_status || "active") === "active");
      const studentMap = new Map(studentList.map((student) => [student.id, student]));

      setAllStudents(fullStudentList);
      setStudents(studentList);
      setOrders((ordersRes.data || []).map((order) => ({
        ...order,
        student: studentMap.get(order.student_id),
      })).filter((order) => order.student) as DashboardOrder[]);
      setAttendanceLogs(((attendanceRes.data || []) as AttendanceLog[]).filter((log) => studentMap.has(log.student_id)));
      setLeaveRecords(((leaveRecordsRes.data || []) as LeaveRecord[]).filter((record) => studentMap.has(record.student_id) && isAllDayLeaveRecord(record)));
      if (!studyRes.error) setExamStudyCourseIds(new Set((studyRes.data || []).map((course) => course.id)));
      setAutomationRuns((automationRes.data || []) as AutomationRun[]);
      // A refresh started before a quick add may not include the new task yet.
      if (!tasksRes.error && taskRevisionAtFetch === taskRevision.current && today === getToday()) {
        setAdminTasks((tasksRes.data || []) as AdminTask[]);
      }
      const todayLeaveStudentIds = new Set(((leaveRecordsRes.data || []) as LeaveRecord[])
        .filter((record) => studentMap.has(record.student_id) && isAllDayLeaveRecord(record))
        .map((record) => record.student_id));
      const cancelledTransportIds = transportCancelRes.error
        ? new Set<string>()
        : new Set(((transportCancelRes.data || []) as TransportCancellation[]).map((item) => item.schedule_id));
      if (transportCancelRes.error) console.warn("交通車取消紀錄讀取失敗:", transportCancelRes.error.message);
      if (transportRes.error) {
        console.warn("交通車排程讀取失敗:", transportRes.error.message);
        setTransportSchedules([]);
      } else {
        setTransportSchedules(((transportRes.data || []) as TransportSchedule[]).filter((schedule) => {
          if (cancelledTransportIds.has(schedule.id)) return false;
          if (schedule.student_id && todayLeaveStudentIds.has(schedule.student_id)) return false;
          if (schedule.start_date || schedule.end_date) {
            if (schedule.start_date && today < schedule.start_date) return false;
            if (schedule.end_date && today > schedule.end_date) return false;
            if (schedule.schedule_type === "weekly") {
              const selectedWeekdays = schedule.weekdays?.length ? schedule.weekdays : [schedule.weekday];
              return selectedWeekdays.includes(todayWeekday === 0 ? 7 : todayWeekday);
            }
            return true;
          }
          if (schedule.schedule_type === "temporary") return schedule.schedule_date === today;
          return schedule.weekday === todayWeekday;
        }));
      }
    } catch (err) {
      console.error("儀表板資料同步失敗:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  const cancelTodayTransport = async (schedule: TransportSchedule) => {
    const today = getToday();
    if (!confirm(`確定取消 ${schedule.student_name} 今天 ${schedule.transport_time.slice(0, 5)} 的交通車？`)) return;
    const { error } = await supabase.from("transport_cancellations").upsert({
      schedule_id: schedule.id,
      cancel_date: today,
      student_id: schedule.student_id || null,
      student_name: schedule.student_name,
      grade: schedule.grade || null,
      transport_time: schedule.transport_time,
      direction: schedule.direction,
      reason: "當日取消",
    }, { onConflict: "schedule_id,cancel_date" });
    if (error) return alert(`取消交通車失敗：${error.message}\n請確認已在 Supabase 執行 database/transport_cancellations.sql`);
    await fetchDashboard();
  };

  useEffect(() => {
    const initialTimer = window.setTimeout(() => void fetchDashboard(), 0);
    const interval = window.setInterval(() => void fetchDashboard(), 30000);
    const handleFocus = () => void fetchDashboard();
    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [fetchDashboard]);

  const allLeaveStudentIds = useMemo(
    () => new Set([
      ...attendanceLogs.filter((log) => log.status === "leave" && !log.course_id).map((log) => log.student_id),
      ...leaveRecords.map((record) => record.student_id),
    ]),
    [attendanceLogs, leaveRecords]
  );

  const stats = useMemo(() => {
    const arrivedStatuses = ["arrived", "homework_done", "left"];
    const arrived = new Set(attendanceLogs
      .filter((log) => arrivedStatuses.includes(log.status))
      .map((log) => log.student_id)).size;
    const leave = allLeaveStudentIds.size;
    const left = new Set(attendanceLogs
      .filter((log) => log.status === "left")
      .map((log) => log.student_id)).size;
    const homeworkPending = attendanceLogs.filter((log) => log.status === "arrived" && !examStudyCourseIds.has(log.course_id || "")).length;
    const received = orders.filter((order) => order.received).length;
    const unreceived = orders.filter((order) => !order.received).length;
    const unchargedReceived = orders.filter((order) => order.received && !order.charged).length;
    const missingMeal = orders.filter((order) => !order.meal_id).length;
    const primaryOrders = orders.filter((order) => getDivision(order.student?.grade) === "primary");
    const juniorOrders = orders.filter((order) => getDivision(order.student?.grade) === "junior");
    const studentMap = new Map(students.map((student) => [student.id, student]));
    const leaveStudents = Array.from(allLeaveStudentIds)
      .map((studentId) => studentMap.get(studentId))
      .filter((student): student is Student => Boolean(student));
    const primaryLeave = leaveStudents.filter((student) => getDivision(student.grade) === "primary").length;
    const juniorLeave = leaveStudents.filter((student) => getDivision(student.grade) === "junior").length;

    return {
      totalStudents: students.length,
      arrived,
      leave,
      left,
      homeworkPending,
      orders: orders.length,
      received,
      unreceived,
      unchargedReceived,
      missingMeal,
      primaryOrders: primaryOrders.length,
      primaryReceived: primaryOrders.filter((order) => order.received).length,
      juniorOrders: juniorOrders.length,
      juniorReceived: juniorOrders.filter((order) => order.received).length,
      primaryLeave,
      juniorLeave,
    };
  }, [allLeaveStudentIds, attendanceLogs, examStudyCourseIds, orders, students]);

  const statusDashboard = useMemo(() => {
    const active = allStudents.filter((student) => (student.enrollment_status || "active") === "active");
    const totalMealBalance = active.reduce((sum, student) => sum + Number(student.balance || 0), 0);
    const lowBalance = active
      .filter((student) => {
        const fixedDays = Array.isArray(student.fixed_days_off) ? student.fixed_days_off : [];
        return (student.auto_order === true || fixedDays.length > 0) && Number(student.balance || 0) < 200;
      })
      .sort((a, b) => Number(a.balance || 0) - Number(b.balance || 0));
    const presentIds = new Set(
      attendanceLogs
        .filter((log) => ["arrived", "homework_done", "left"].includes(log.status))
        .map((log) => log.student_id)
    );
    const todayLeave = active
      .filter((student) => allLeaveStudentIds.has(student.id))
      .sort((a, b) => `${a.grade}${a.name}`.localeCompare(`${b.grade}${b.name}`, "zh-TW"));
    const absent = active
      .filter((student) => isStudentExpectedOnDate(student, getToday()) && !presentIds.has(student.id) && !allLeaveStudentIds.has(student.id))
      .sort((a, b) => `${a.grade}${a.name}`.localeCompare(`${b.grade}${b.name}`, "zh-TW"));
    const noLine = active.filter((student) => {
      const relations = student.student_parent_relations || [];
      return !relations.some((relation) => {
        const parents = Array.isArray(relation.parents) ? relation.parents : [relation.parents];
        return parents.some((parent) => Boolean(parent?.line_user_id));
      });
    }).sort((a, b) => `${a.grade}${a.name}`.localeCompare(`${b.grade}${b.name}`, "zh-TW"));

    return {
      active,
      totalMealBalance,
      lowBalance,
      todayLeave,
      absent,
      noLine,
    };
  }, [allStudents, allLeaveStudentIds, attendanceLogs]);

  const dataQuality = useMemo(() => {
    const active = allStudents.filter((student) => (student.enrollment_status || "active") === "active");
    const getParents = (student: Student) => (student.student_parent_relations || [])
      .flatMap((relation) => Array.isArray(relation.parents) ? relation.parents : [relation.parents])
      .filter(Boolean) as { phone?: string | null; line_user_id?: string | null }[];
    const hasParent = (student: Student) => getParents(student).length > 0;
    const hasPhone = (student: Student) => {
      const parentHasPhone = getParents(student).some((parent) => Boolean(parent.phone));
      return Boolean(student.student_phone) || parentHasPhone;
    };
    const hasLine = (student: Student) => getParents(student).some((parent) => Boolean(parent.line_user_id));
    const fixedMealDays = (student: Student) => Array.isArray(student.fixed_days_off) ? student.fixed_days_off.length : 0;

    return {
      noPhone: active.filter((student) => !hasPhone(student)),
      noParent: active.filter((student) => !hasParent(student)),
      noLine: active.filter((student) => !hasLine(student)),
      noGrade: active.filter((student) => !student.grade),
      abnormalBalance: active.filter((student) => student.balance === null || student.balance === undefined || Number(student.balance) < 0),
      withdrawnFixedMeal: allStudents.filter((student) => student.enrollment_status === "withdrawn" && fixedMealDays(student) > 0),
    };
  }, [allStudents]);

  const leaveStudents = useMemo(() => {
    const studentMap = new Map(students.map((student) => [student.id, student]));
    return Array.from(allLeaveStudentIds)
      .map((studentId) => studentMap.get(studentId))
      .filter((student): student is Student => Boolean(student))
      .sort(compareStudentsByGrade);
  }, [allLeaveStudentIds, students]);

  const unreceivedOrders = useMemo(
    () => orders
      .filter((order) => !order.received)
      .sort((a, b) => (a.student?.grade || "").localeCompare(b.student?.grade || "", "zh-TW"))
      .slice(0, 16),
    [orders]
  );

  const abnormalOrders = useMemo(
    () => orders.filter((order) => !order.meal_id || (order.received && !order.charged)).slice(0, 12),
    [orders]
  );

  const sortedAdminTasks = useMemo(
    () => [...adminTasks].sort((a, b) => {
      if ((a.status === "pending") !== (b.status === "pending")) return a.status === "pending" ? -1 : 1;
      return a.task_time.localeCompare(b.task_time);
    }),
    [adminTasks]
  );
  const visibleAdminTasks = showAllTasks ? sortedAdminTasks : sortedAdminTasks.slice(0, taskPreviewLimit);

  const latestRun = (jobName: string) => automationRuns.find((run) => run.job_name === jobName);
  const orderRun = latestRun("generate_orders");
  const settleRun = latestRun("settle_orders");

  const runStatusLabel: Record<string, string> = {
    success: "已執行",
    skipped: "已略過",
    partial: "部分完成",
    failed: "失敗",
  };

  const systemChecks = [
    {
      label: "固定訂餐名單",
      value: `${stats.orders} 筆`,
      note: stats.orders > 0 ? "今日訂餐已建立" : "若固定訂餐未出現，可到今日訂餐補產",
      tone: stats.orders > 0 ? "green" : "amber",
    },
    {
      label: "餐費結算",
      value: stats.unchargedReceived > 0 ? `${stats.unchargedReceived} 筆待扣` : "正常",
      note: stats.unchargedReceived > 0 ? "可到今日訂餐執行結算" : "目前沒有已領未扣款",
      tone: stats.unchargedReceived > 0 ? "amber" : "green",
    },
    {
      label: "缺餐點訂單",
      value: stats.missingMeal,
      note: stats.missingMeal > 0 ? "需先補餐點，避免扣款失敗" : "今日訂單餐點完整",
      tone: stats.missingMeal > 0 ? "red" : "green",
    },
    {
      label: "排程紀錄",
      value: orderRun ? runStatusLabel[orderRun.status] || orderRun.status : "未記錄",
      note: orderRun
        ? orderRun.message || `產單成功 ${orderRun.success_count}，略過 ${orderRun.skipped_count}`
        : "只代表自動排程沒有留下紀錄，不代表名單一定錯誤",
      tone: orderRun?.status === "failed" ? "red" : orderRun ? "green" : "slate",
    },
    {
      label: "結算紀錄",
      value: settleRun ? runStatusLabel[settleRun.status] || settleRun.status : "未記錄",
      note: settleRun
        ? settleRun.message || `扣款成功 ${settleRun.success_count}，略過 ${settleRun.skipped_count}`
        : "若今日還沒結算，這裡會顯示未記錄",
      tone: settleRun?.status === "failed" ? "red" : settleRun ? "green" : "slate",
    },
  ];

  const cards = [
    { label: "今日到班", value: `${stats.arrived}/${stats.totalStudents}`, note: `請假 ${stats.leave} · 已離班 ${stats.left}`, tone: "blue" },
    {
      label: "今日訂餐",
      value: stats.orders,
      note: `國小 ${stats.primaryReceived}/${stats.primaryOrders} · 國中 ${stats.juniorReceived}/${stats.juniorOrders}`,
      tone: "green",
    },
    { label: "作業未完", value: stats.homeworkPending, note: "狀態仍為到班", tone: "rose" },
    { label: "今日全天請假", value: stats.leave, note: `國小 ${stats.primaryLeave} · 國中 ${stats.juniorLeave}`, tone: "amber" },
  ];

  const taskTypeLabel: Record<string, string> = {
    early_leave: "提早離開",
    pickup: "接送提醒",
    call_parent: "聯絡家長",
    payment: "收費提醒",
    other: "其他事項",
  };
  const transportDirectionLabel: Record<TransportSchedule["direction"], string> = {
    inbound: "搭車來",
    outbound: "搭車回去",
  };
  const transportDirectionClass: Record<TransportSchedule["direction"], string> = {
    inbound: "bg-blue-50 text-blue-700",
    outbound: "bg-emerald-50 text-emerald-700",
  };

  const toneClass: Record<string, string> = {
    blue: "border-blue-100 bg-blue-50 text-blue-700",
    green: "border-green-100 bg-green-50 text-green-700",
    rose: "border-rose-100 bg-rose-50 text-rose-700",
    amber: "border-amber-100 bg-amber-50 text-amber-700",
  };

  const systemToneClass: Record<string, string> = {
    green: "border-green-100 bg-green-50 text-green-700",
    amber: "border-amber-100 bg-amber-50 text-amber-700",
    red: "border-red-100 bg-red-50 text-red-700",
    slate: "border-slate-200 bg-slate-50 text-slate-600",
  };

  const closeQuickTask = () => {
    setQuickTaskOpen(false);
    quickTaskButton.current?.focus();
  };

  const addQuickTask = async ({ date, time, title }: QuickAdminTaskDraft) => {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) throw new Error("請重新登入，再新增待辦。");
    const payload = {
      task_date: date,
      task_time: time,
      title,
      task_type: "other",
      status: "pending",
      notify_staff: false,
      notification_group_ids: [],
    };
    const { data, error } = await supabase
      .from("admin_tasks")
      .insert({ ...payload, created_by: userData.user.id })
      .select(adminTaskFields)
      .single();
    if (error) {
      console.warn("快速新增行政待辦失敗:", error.message);
      throw new Error("新增待辦失敗，內容已保留，請稍後再試。");
    }

    if (data.task_date === getToday()) {
      taskRevision.current += 1;
      setAdminTasks((current) => [...current.filter((task) => task.id !== data.id), data]);
      setShowAllTasks(true);
    }
    setQuickTaskNotice(`已加入 ${date} ${time} · ${title}`);
    closeQuickTask();

    void logOperation({
      action: "admin_task_create",
      targetType: "admin_task",
      targetId: data.id,
      targetName: title,
      metadata: { ...payload, source: "dashboard_quick_add" },
    });
  };

  const completeAdminTask = async (task: AdminTask) => {
    if (task.status === "done") return;

    setAdminTasks((current) => current.map((item) =>
      item.id === task.id ? { ...item, status: "done" } : item
    ));

    const { error } = await supabase
      .from("admin_tasks")
      .update({ status: "done", completed_at: new Date().toISOString() })
      .eq("id", task.id);

    if (error) {
      alert("完成待辦失敗：" + error.message);
      fetchDashboard();
      return;
    }

    await logOperation({
      action: "admin_task_complete",
      targetType: "admin_task",
      targetId: task.id,
      targetName: task.title,
      studentId: task.student_id || undefined,
      studentName: task.student_name || undefined,
      metadata: { source: "dashboard" },
    });
  };

  const renderStudentChipsByDivision = (items: Student[], emptyText: string, tone: "amber" | "blue" | "slate") => {
    const groups = (["primary", "junior"] as const).map((division) => ({
      division,
      students: items
        .filter((student) => getDivision(student.grade) === division)
        .sort(compareStudentsByGrade),
    }));
    const chipClass = {
      amber: "border-amber-100 bg-amber-50 text-amber-700",
      blue: "border-blue-100 bg-blue-50 text-blue-700",
      slate: "border-slate-200 bg-slate-50 text-slate-600",
    }[tone];

    if (items.length === 0) {
      return (
        <div className="rounded-3xl border border-dashed border-slate-200 py-10 text-center text-sm font-bold text-slate-400">
          {emptyText}
        </div>
      );
    }

    return (
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((group) => (
          <div key={group.division} className="rounded-2xl bg-slate-50/70 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-sm font-black text-slate-700">{divisionLabel[group.division]}</h4>
              <span className="rounded-full bg-white px-2.5 py-1 text-xs font-black text-slate-500">{group.students.length} 人</span>
            </div>
            {group.students.length === 0 ? (
              <p className="text-sm font-bold text-slate-400">目前沒有</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {group.students.map((student) => (
                  <span key={student.id} className={`rounded-xl border px-3 py-2 text-sm font-black ${chipClass}`}>
                    {student.grade || "未分級"} · {student.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const statusCardClass: Record<string, string> = {
    green: "border-emerald-100 bg-emerald-50 text-emerald-700",
    slate: "border-slate-200 bg-slate-50 text-slate-600",
    red: "border-red-100 bg-red-50 text-red-700",
    amber: "border-amber-100 bg-amber-50 text-amber-700",
    blue: "border-blue-100 bg-blue-50 text-blue-700",
    purple: "border-purple-100 bg-purple-50 text-purple-700",
  };

  const renderQualityList = (
    title: string,
    items: Student[],
    emptyText: string,
    tone: string,
    getDetail?: (student: Student) => string
  ) => (
    <div className="rounded-3xl border border-slate-100 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-sm font-black text-slate-900">{title}</h4>
        <span className={`rounded-full px-2.5 py-1 text-xs font-black ${statusCardClass[tone]}`}>{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 px-3 py-4 text-center text-sm font-bold text-slate-400">{emptyText}</p>
      ) : (
        <div className="space-y-2">
          {items.slice(0, 10).map((student) => (
            <div key={student.id} className={`rounded-2xl border px-3 py-2 text-sm font-black ${statusCardClass[tone]}`}>
              <span>{student.grade || "未分級"} · {student.name}</span>
              {getDetail && <span className="ml-1 opacity-75">{getDetail(student)}</span>}
            </div>
          ))}
          {items.length > 10 && (
            <p className="text-xs font-black text-slate-400">還有 {items.length - 10} 筆，請到學生管理查看。</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="brand-panel rounded-3xl px-5 py-4 shadow-[0_12px_28px_rgba(125,35,77,0.16)]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-rose-200">今日營運儀表板</p>
            <h2 className="mt-0.5 text-xl font-black tracking-tight">今天狀況一眼看</h2>
            <p className="mt-1 text-xs font-bold text-slate-300">{getToday()} · 每 30 秒自動刷新</p>
          </div>
          <button onClick={fetchDashboard} className="rounded-2xl bg-white/10 px-4 py-2 text-sm font-black text-white hover:bg-white/15">
            {loading ? "同步中..." : "重新整理"}
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className={`rounded-3xl border p-5 ${toneClass[card.tone]}`}>
            <p className="text-sm font-black tracking-wide opacity-70">{card.label}</p>
            <p className="mt-3 text-3xl font-black md:text-[2.35rem]">{card.value}</p>
            <p className="mt-2 text-[15px] font-bold opacity-75">{card.note}</p>
          </div>
        ))}
      </div>

      <section className="app-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-black uppercase tracking-wider text-orange-500">Front Desk Tasks</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">今日行政待辦</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-black text-orange-700">
              {adminTasks.filter((task) => task.status === "pending").length} 件待處理
            </span>
            <button
              ref={quickTaskButton}
              type="button"
              aria-expanded={quickTaskOpen}
              aria-controls={quickTaskOpen ? "quick-admin-task-form" : undefined}
              onClick={() => {
                if (quickTaskOpen) return document.querySelector<HTMLInputElement>("#quick-admin-task-form input")?.focus();
                setQuickTaskNotice("");
                setQuickTaskOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3 text-sm font-black text-orange-800 hover:bg-orange-100"
            >
              <Plus size={16} aria-hidden="true" />快速新增
            </button>
          </div>
        </div>

        {quickTaskOpen && <QuickAdminTaskForm onSubmit={addQuickTask} onCancel={closeQuickTask} />}
        {quickTaskNotice && <p role="status" className="mb-4 break-words text-sm font-bold text-emerald-700">{quickTaskNotice}</p>}

        {sortedAdminTasks.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-200 py-10 text-center text-sm font-bold text-slate-400">
            今天沒有行政待辦。
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {visibleAdminTasks.map((task) => (
              <div key={task.id} className={`rounded-2xl border p-4 ${task.status === "done" ? "border-slate-100 bg-slate-50 opacity-70" : "border-orange-100 bg-orange-50/70"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-3">
                    <button
                      onClick={() => completeAdminTask(task)}
                      disabled={task.status === "done"}
                      className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 text-xs font-black transition ${
                        task.status === "done"
                          ? "border-green-500 bg-green-500 text-white"
                          : "border-orange-200 bg-white text-transparent hover:border-green-500 hover:bg-green-50"
                      }`}
                      title={task.status === "done" ? "已完成" : "標記完成"}
                    >
                      ✓
                    </button>
                    <div>
                      <p className="text-2xl font-black text-slate-950">{task.task_time.slice(0, 5)}</p>
                      <p className="mt-1 text-xs font-black text-orange-600">{taskTypeLabel[task.task_type] || "其他事項"}</p>
                    </div>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[11px] font-black ${task.status === "done" ? "bg-slate-200 text-slate-500" : "bg-white text-orange-700"}`}>
                    {task.status === "done" ? "已完成" : "待處理"}
                  </span>
                </div>
                <p className={`mt-3 break-words font-black ${task.status === "done" ? "text-slate-400 line-through" : "text-slate-900"}`}>{task.title}</p>
                {task.student_name && <p className="mt-1 text-sm font-bold text-blue-700">{task.grade || "未分級"} · {task.student_name}</p>}
                {task.note && <p className="mt-1 text-xs font-bold text-slate-500">{task.note}</p>}
                {task.status !== "done" && (
                  <button
                    onClick={() => downloadTaskCalendar(task, 30)}
                    className="mt-3 rounded-xl bg-white px-3 py-2 text-xs font-black text-blue-700 shadow-sm transition hover:bg-blue-600 hover:text-white"
                  >
                    加入行事曆
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {sortedAdminTasks.length > taskPreviewLimit && (
          <button type="button" onClick={() => setShowAllTasks((current) => !current)} aria-expanded={showAllTasks} className="mt-3 rounded-lg px-3 py-2 text-sm font-bold text-orange-800 hover:bg-orange-50">
            {showAllTasks ? "收合待辦" : `顯示全部 ${sortedAdminTasks.length} 件待辦`}
          </button>
        )}
      </section>

      <section className="app-card p-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-black uppercase tracking-wider text-cyan-500">Transport</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">今日交通車</h3>
          </div>
          <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700">
            {transportSchedules.length} 筆排程
          </span>
        </div>

        {transportSchedules.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-200 py-10 text-center text-sm font-bold text-slate-400">
            今天沒有交通車接送排程。
          </div>
        ) : (
          <div className="divide-y divide-cyan-100 overflow-hidden rounded-3xl border border-cyan-100 bg-cyan-50/50">
            {transportSchedules.map((schedule) => (
              <div key={schedule.id} className="grid gap-3 px-4 py-3 transition hover:bg-white/70 sm:grid-cols-[88px_1fr_auto_auto] sm:items-center">
                <div className="flex items-center gap-2 sm:block">
                  <p className="text-2xl font-black tabular-nums text-slate-950">{schedule.transport_time.slice(0, 5)}</p>
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-black sm:mt-1 ${transportDirectionClass[schedule.direction]}`}>
                    {transportDirectionLabel[schedule.direction]}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="font-black text-slate-900">{schedule.grade || "未分級"} · {schedule.student_name}</p>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm font-bold">
                    {schedule.contact_phone && <span className="text-blue-700">電話：{schedule.contact_phone}</span>}
                    {schedule.location && <span className="text-cyan-700">地點：{schedule.location}</span>}
                  </div>
                  {schedule.note && <p className="mt-1 text-xs font-bold text-slate-500">{schedule.note}</p>}
                </div>
                <span className="hidden rounded-full bg-white px-3 py-1 text-xs font-black text-slate-400 sm:inline-flex">
                  {schedule.grade || "未分級"}
                </span>
                <button
                  type="button"
                  onClick={() => void cancelTodayTransport(schedule)}
                  className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-black text-rose-600 transition hover:bg-rose-100"
                >
                  取消今日搭車
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="app-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-amber-500">Leave</p>
              <h3 className="mt-1 text-xl font-black text-slate-950">今日請假名單</h3>
            </div>
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-700">{stats.leave} 人</span>
          </div>

          {renderStudentChipsByDivision(leaveStudents, "今天沒有請假學生。", "amber")}
      </section>

      <section className="app-card p-5">
        <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-black uppercase tracking-wider text-blue-500">Student Status</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">學生狀態儀表板</h3>
            <p className="mt-1 text-[15px] font-bold text-slate-500">一進後台先看哪些資料、出勤與 LINE 綁定需要處理。</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-500">
            低餘額門檻 $200
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[
            { label: "餐費總餘額", value: formatCurrency(statusDashboard.totalMealBalance), tone: "slate", note: "目前在班學生" },
            { label: "在班", value: statusDashboard.active.length, tone: "green", note: "會進入點名與訂餐" },
            { label: "低餘額", value: statusDashboard.lowBalance.length, tone: "red", note: "建議安排儲值" },
            { label: "今日請假", value: statusDashboard.todayLeave.length, tone: "amber", note: "家長或老師已登記" },
            { label: "尚未點名", value: statusDashboard.absent.length, tone: "blue", note: "不代表今天應到" },
            { label: "未綁 LINE", value: statusDashboard.noLine.length, tone: "purple", note: "無法主動通知家長" },
          ].map((item) => (
            <div key={item.label} className={`rounded-2xl border p-4 ${statusCardClass[item.tone]}`}>
              <p className="text-sm font-black opacity-75">{item.label}</p>
              <p className={`mt-2 font-black ${item.label === "餐費總餘額" ? "text-2xl" : "text-3xl"}`}>{item.value}</p>
              <p className="mt-1 text-xs font-bold leading-snug opacity-75">{item.note}</p>
            </div>
          ))}
        </div>

      </section>

      <section className="app-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-blue-500">Meals</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">尚未領餐</h3>
          </div>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700">{stats.unreceived} 人</span>
        </div>

        {renderStudentChipsByDivision(
          unreceivedOrders.map((order) => order.student).filter((student): student is Student => Boolean(student)),
          "目前沒有未領餐學生。",
          "blue"
        )}
      </section>

      {(stats.unchargedReceived > 0 || stats.missingMeal > 0) && (
        <div className="rounded-3xl border border-red-100 bg-red-50 p-5 text-red-800">
          <h3 className="text-lg font-black">需要處理的帳務異常</h3>
          <p className="mt-1 text-sm font-bold">已領未扣款 {stats.unchargedReceived} 筆，缺少餐點 {stats.missingMeal} 筆。</p>
        </div>
      )}

      <section className="app-card p-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-black uppercase tracking-wider text-emerald-500">System Check</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">今日系統提醒</h3>
            <p className="mt-1 text-[15px] font-bold text-slate-500">直接對應今日訂餐、扣款與排程紀錄。</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-500">{getToday()}</span>
        </div>

        <div className="grid gap-3 md:grid-cols-5">
          {systemChecks.map((check) => (
            <div key={check.label} className={`rounded-2xl border p-4 ${systemToneClass[check.tone]}`}>
              <p className="text-sm font-black opacity-70">{check.label}</p>
              <p className="mt-2 text-2xl font-black">{check.value}</p>
              <p className="mt-1 text-sm font-bold leading-snug opacity-75">{check.note}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="app-card p-5">
        <div className="mb-4 flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-black uppercase tracking-wider text-fuchsia-500">Data Quality</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">資料品質檢查</h3>
            <p className="mt-1 text-sm font-bold text-slate-500">把會影響點名、通知、訂餐與帳務的資料問題集中列出。</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-500">
            共 {Object.values(dataQuality).reduce((sum, items) => sum + items.length, 0)} 筆待確認
          </span>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {renderQualityList("沒電話", dataQuality.noPhone, "目前都有電話資料。", "amber")}
          {renderQualityList("沒家長", dataQuality.noParent, "目前都有家長關聯。", "red")}
          {renderQualityList("沒 LINE", dataQuality.noLine, "目前都有家長 LINE。", "purple")}
          {renderQualityList("沒年級", dataQuality.noGrade, "目前都有設定年級。", "blue")}
          {renderQualityList("餘額異常", dataQuality.abnormalBalance, "目前沒有負數或空白餘額。", "red", (student) => `$${student.balance ?? "空白"}`)}
          {renderQualityList("固定訂餐但沒有在班", dataQuality.withdrawnFixedMeal, "目前沒有退班學生保留固定訂餐。", "amber")}
        </div>
      </section>

      {abnormalOrders.length > 0 && (
        <section className="app-card p-5">
          <div className="mb-4">
            <p className="text-xs font-black uppercase tracking-widest text-red-500">Check</p>
            <h3 className="mt-1 text-xl font-black text-slate-950">訂單檢查清單</h3>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {abnormalOrders.map((order) => (
              <div key={order.id} className="rounded-2xl border border-red-100 bg-red-50/70 p-4">
                <p className="font-black text-slate-900">{order.student?.name || "未知學生"}</p>
                <p className="mt-1 text-sm font-bold text-red-600">
                  {!order.meal_id ? "缺少餐點" : "已領未扣款"}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

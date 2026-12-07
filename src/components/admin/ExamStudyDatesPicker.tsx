"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { attendanceWeekdays } from "@/lib/attendanceSchedule";
import {
  examStudyCalendar, examStudyDatesForWeekdays, examStudyWeekday,
  maxExamStudyDates, shiftExamStudyMonth, sortExamStudyDates,
} from "@/lib/examStudySchedule";

type Props = {
  today: string;
  dates: string[];
  onChange: (dates: string[]) => void;
  disabled?: boolean;
};

export default function ExamStudyDatesPicker({ today, dates, onChange, disabled }: Props) {
  const [mode, setMode] = useState<"calendar" | "weekdays">("calendar");
  const [month, setMonth] = useState(() => dates[0]?.slice(0, 7) || today.slice(0, 7));
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [error, setError] = useState("");
  const selected = new Set(dates);
  const [year, monthNumber] = month.split("-").map(Number);
  const toggleClass = "rounded-md px-3 py-2 text-sm font-bold transition-colors hover:bg-slate-100 disabled:opacity-50";
  const navClass = "grid h-9 w-9 place-items-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40";

  const updateDates = (values: string[]) => {
    const next = sortExamStudyDates(values);
    if (next.length > maxExamStudyDates) {
      setError(`一次最多可新增 ${maxExamStudyDates} 天留班。`);
      return;
    }
    setError("");
    onChange(next);
  };

  const addWeekdays = () => {
    try {
      if (fromDate && fromDate < today) throw new Error("起始日期不可早於今天。");
      const additions = examStudyDatesForWeekdays(fromDate, toDate, weekdays);
      if (!additions.length) throw new Error("這段日期內沒有符合的星期。");
      updateDates([...dates, ...additions]);
    } catch (error) {
      setError(error instanceof Error ? error.message : "無法加入日期，請確認設定。");
    }
  };

  return (
    <section aria-label="留班日期" className="space-y-4 border-y border-slate-200 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-black text-slate-900">留班日期</h3>
        <div role="group" aria-label="選擇日期方式" className="flex flex-wrap gap-1 rounded-lg border border-slate-200 p-1">
          <button type="button" aria-pressed={mode === "calendar"} disabled={disabled} onClick={() => { setMode("calendar"); setError(""); }} className={`${toggleClass} ${mode === "calendar" ? "bg-violet-100 text-violet-800" : "text-slate-600"}`}>選日期</button>
          <button type="button" aria-pressed={mode === "weekdays"} disabled={disabled} onClick={() => { setMode("weekdays"); setError(""); }} className={`${toggleClass} ${mode === "weekdays" ? "bg-violet-100 text-violet-800" : "text-slate-600"}`}>按星期加入</button>
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8">
        {mode === "calendar" ? <div className="w-full max-w-[23rem]">
          <div className="flex items-center justify-between gap-2">
            <button type="button" aria-label="上個月" title="上個月" disabled={disabled || month <= today.slice(0, 7)} onClick={() => setMonth(shiftExamStudyMonth(month, -1))} className={navClass}><ChevronLeft size={17} aria-hidden="true" /></button>
            <p aria-live="polite" className="text-sm font-black text-slate-900">{year} 年 {monthNumber} 月</p>
            <button type="button" aria-label="下個月" title="下個月" disabled={disabled || month === "9999-12"} onClick={() => setMonth(shiftExamStudyMonth(month, 1))} className={navClass}><ChevronRight size={17} aria-hidden="true" /></button>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-1 text-center">
            {attendanceWeekdays.map((day) => <span key={day.value} className="py-1 text-xs font-bold text-slate-500">{day.shortLabel}</span>)}
            {examStudyCalendar(month).map((date, index) => date
              ? <button type="button" key={date} aria-label={`${date} ${attendanceWeekdays[examStudyWeekday(date) - 1].label}`} aria-pressed={selected.has(date)} aria-current={date === today ? "date" : undefined} disabled={disabled || date < today} onClick={() => updateDates(selected.has(date) ? dates.filter((day) => day !== date) : [...dates, date])}
                className={`h-9 rounded-md text-sm font-bold transition-colors disabled:cursor-default disabled:opacity-35 sm:h-10 ${selected.has(date) ? "bg-violet-700 text-white hover:bg-violet-800" : "bg-white text-slate-700 hover:bg-violet-50"} ${date === today ? "ring-1 ring-inset ring-violet-400" : ""}`}>
                {Number(date.slice(8, 10))}
              </button> : <span key={`blank-${index}`} aria-hidden="true" className="h-9 sm:h-10" />)}
          </div>
        </div> : <div className="min-w-0 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 space-y-1"><span className="text-xs font-bold text-slate-600">起始日期</span><input type="date" min={today} value={fromDate} onChange={(event) => { const value = event.target.value; setFromDate(value); if (value && toDate < value) setToDate(value); setError(""); }} className="app-input px-3 py-2 text-sm" disabled={disabled} /></label>
            <label className="min-w-0 space-y-1"><span className="text-xs font-bold text-slate-600">結束日期</span><input type="date" min={fromDate || today} value={toDate} onChange={(event) => { setToDate(event.target.value); setError(""); }} className="app-input px-3 py-2 text-sm" disabled={disabled} /></label>
          </div>
          <div role="group" aria-label="每週留班日" className="flex flex-wrap gap-1.5">
            {attendanceWeekdays.map((day) => <button key={day.value} type="button" disabled={disabled} aria-pressed={weekdays.includes(day.value)}
              onClick={() => { setWeekdays((current) => current.includes(day.value) ? current.filter((value) => value !== day.value) : [...current, day.value]); setError(""); }}
              className={`min-h-9 rounded-md border px-2.5 text-sm font-bold ${weekdays.includes(day.value) ? "border-violet-700 bg-violet-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-violet-50"}`}>
              {day.label}
            </button>)}
          </div>
          <button type="button" onClick={addWeekdays} disabled={disabled || !fromDate || !toDate || !weekdays.length} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-violet-50 px-3 text-sm font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-40"><Plus size={16} aria-hidden="true" />加入符合日期</button>
        </div>}
        <div className="min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-black text-slate-900">已選 {dates.length} 天</h4>
            {dates.length > 0 && <button type="button" onClick={() => updateDates([])} disabled={disabled} className="rounded-md px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100">清除日期</button>}
          </div>
          {dates.length ? <ul className="flex max-h-52 flex-wrap content-start gap-1.5 overflow-y-auto py-1" aria-label="已選留班日期">
            {dates.map((date) => <li key={date} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-violet-50 pl-2 text-xs font-bold text-violet-800">
              <span>{date} {attendanceWeekdays[examStudyWeekday(date) - 1].label}</span>
              <button type="button" aria-label={`移除 ${date}`} title={`移除 ${date}`} disabled={disabled} onClick={() => updateDates(dates.filter((day) => day !== date))} className="grid h-8 w-8 place-items-center rounded-md hover:bg-violet-100"><X size={14} aria-hidden="true" /></button>
            </li>)}
          </ul> : <p className="py-2 text-sm text-slate-500">尚未選擇日期</p>}
          {error && <p role="alert" className="text-sm font-bold text-rose-700">{error}</p>}
        </div>
      </div>
    </section>
  );
}

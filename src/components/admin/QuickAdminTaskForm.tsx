"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getTaipeiNow, getToday } from "@/lib/date";
import { parseQuickAdminTask, validQuickTaskDate, validQuickTaskTime } from "@/lib/quickAdminTask";

export type QuickAdminTaskDraft = ReturnType<typeof parseQuickAdminTask>;

export default function QuickAdminTaskForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (draft: QuickAdminTaskDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [defaults] = useState(() => ({ date: getToday(), time: getTaipeiNow().toTimeString().slice(0, 5) }));
  const [input, setInput] = useState("");
  const [dateOverride, setDateOverride] = useState<string>();
  const [timeOverride, setTimeOverride] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const parsed = parseQuickAdminTask(input, defaults.date, defaults.time);
  const draft = { ...parsed, date: dateOverride ?? parsed.date, time: timeOverride ?? parsed.time };

  useEffect(() => { inputRef.current?.focus(); }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || !draft.title || !validQuickTaskDate(draft.date) || !validQuickTaskTime(draft.time)) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      await onSubmit(draft);
    } catch (error) {
      setError(error instanceof Error ? error.message : "新增待辦失敗，內容已保留，請稍後再試。");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <form
      id="quick-admin-task-form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && !submitting.current) onCancel();
      }}
      className="mb-4 space-y-3 rounded-lg border border-orange-100 bg-orange-50/40 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          value={input}
          onChange={(event) => {
            const next = event.target.value;
            const nextParsed = parseQuickAdminTask(next, defaults.date, defaults.time);
            if (nextParsed.date !== parsed.date) setDateOverride(undefined);
            if (nextParsed.time !== parsed.time) setTimeOverride(undefined);
            setInput(next);
            setError("");
          }}
          aria-label="快速新增待辦事項"
          placeholder="例如：下午3.叫點心"
          maxLength={240}
          disabled={saving}
          className="app-input min-w-0 flex-[1_1_16rem] rounded-lg px-3 py-2.5 text-base text-slate-900"
        />
        <button type="submit" disabled={saving || !draft.title || !validQuickTaskDate(draft.date) || !validQuickTaskTime(draft.time)} className="min-h-11 rounded-lg bg-orange-700 px-4 text-sm font-bold text-white hover:bg-orange-800 disabled:bg-slate-200 disabled:text-slate-500">
          {saving ? "新增中…" : "加入待辦"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="min-h-11 rounded-lg px-3 text-sm font-bold text-slate-600 hover:bg-white disabled:text-slate-400">取消</button>
      </div>
      {input.trim() && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2 font-bold text-slate-600">
            日期
            <input type="date" required value={draft.date} onChange={(event) => setDateOverride(event.target.value)} disabled={saving} className="app-input w-36 rounded-lg px-2 py-1.5 text-slate-900" />
          </label>
          <label className="flex items-center gap-2 font-bold text-slate-600">
            時間
            <input type="time" required value={draft.time} onChange={(event) => setTimeOverride(event.target.value)} disabled={saving} className="app-input w-28 rounded-lg px-2 py-1.5 text-slate-900" />
          </label>
          <p className="min-w-0 break-words font-bold text-slate-900">{draft.title || "請輸入待辦事項"}</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm font-bold text-rose-700">{error}</p>}
    </form>
  );
}

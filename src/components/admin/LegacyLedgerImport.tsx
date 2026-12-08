"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileUp, Plus } from "lucide-react";
import { getToday } from "@/lib/date";
import { supabase } from "@/lib/supabase";
import { legacyLedgerMaxRows, newLegacyLedgerDraft, validateLegacyLedgerDraft, type LegacyLedgerDraft } from "@/lib/legacyLedger";
import { readLegacyLedgerFile, type LegacyLedgerFile } from "@/lib/legacyLedgerFile";

type ImportDraft = LegacyLedgerDraft & { included: boolean };
type ImportResult = { imported: number; duplicates: number };
type Props = { student: { id: string; name: string }; onCancel: () => void; onImported: (result: ImportResult) => void };
const columnFields = [
  ["date", "日期時間", "2025-10-17 21:09:09"], ["description", "明細", ""],
  ["amount", "金額", ""], ["balance", "舊餘額（選填）", ""],
] as const;
const numberLabel = (value: number) => `${value > 0 ? "+" : ""}${value.toLocaleString("zh-TW")}`;
const toolbarButton = "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40";

export default function LegacyLedgerImport({ student, onCancel, onImported }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [document, setDocument] = useState<LegacyLedgerFile | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [sheetIndex, setSheetIndex] = useState<number | null>(null);
  const [rows, setRows] = useState<ImportDraft[]>([]);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedSheet = sheetIndex === null ? null : document?.sheets[sheetIndex];

  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => {
    if (!file || !document || document.kind === "excel") return;
    const url = URL.createObjectURL(new Blob([file], { type: document.mimeType }));
    const timer = window.setTimeout(() => setSourceUrl(url), 0);
    return () => { window.clearTimeout(timer); URL.revokeObjectURL(url); };
  }, [file, document]);

  const readFile = async (selected: File) => {
    if (writing.current) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setFile(selected);
    setSourceUrl("");
    setDocument(null);
    setRows([]);
    setSheetIndex(null);
    setError("");
    setProgress("讀取檔案…");
    try {
      const result = await readLegacyLedgerFile(selected, getToday(), controller.signal, (label) => {
        if (!controller.signal.aborted) setProgress(label);
      });
      if (controller.signal.aborted) return;
      setDocument(result);
      if (result.sheets.length === 1) {
        setSheetIndex(0);
        if (result.sheets[0].rows.length <= legacyLedgerMaxRows) setRows(result.sheets[0].rows.map((row) => ({ ...row, included: true })));
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "讀取檔案失敗，請換一份檔案重試。");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setProgress("");
      }
    }
  };

  const chooseSheet = (index: number | null) => {
    const next = index === null ? null : document?.sheets[index];
    setRows(next && next.rows.length <= legacyLedgerMaxRows ? next.rows.map((row) => ({ ...row, included: true })) : []);
    setSheetIndex(index);
    setError("");
  };
  const update = (index: number, patch: Partial<ImportDraft>) => {
    setRows((current) => current.map((row, i) => i === index ? { ...row, ...patch } : row));
    setError("");
  };

  const today = getToday();
  const reviewed = useMemo(() => rows.map((row) => validateLegacyLedgerDraft(row, today)), [rows, today]);
  const included = reviewed.filter((_, index) => rows[index].included);
  const validRows = included.flatMap((result) => result.row ? [result.row] : []);
  const invalid = included.length - validRows.length;
  const subtotal = validRows.reduce((sum, row) => sum + row.amount, 0);
  const tooMany = Boolean(selectedSheet && selectedSheet.rows.length > legacyLedgerMaxRows);

  const save = async () => {
    if (!document || !validRows.length || invalid || writing.current) return;
    if (!window.confirm(`確定將 ${validRows.length} 筆舊系統明細匯入「${student.name}」？\n目前餐費餘額不會變動。`)) return;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await supabase.rpc("import_legacy_meal_transactions", {
        p_student_id: student.id, p_source_kind: document.kind, p_rows: validRows,
      });
      if (result.error) {
        if (result.error.code === "PGRST202") throw new Error("舊明細匯入尚未完成資料庫設定。目前沒有寫入資料。");
        throw new Error(result.error.message);
      }
      const data = result.data as ImportResult;
      if (!Number.isInteger(data?.imported) || !Number.isInteger(data?.duplicates)
        || data.imported < 0 || data.duplicates < 0 || data.imported + data.duplicates !== validRows.length) {
        throw new Error("無法確認結果，請先查看舊系統明細。相同資料再次匯入會略過。");
      }
      onImported(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "匯入失敗，請稍後再試。");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const cancel = () => {
    if (writing.current || (rows.length && !window.confirm("尚未匯入這份明細，確定返回？"))) return;
    pending.current?.abort();
    onCancel();
  };

  return (
    <div className="flex min-h-0 flex-col">
      <header className="shrink-0 border-b border-slate-200 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="transaction-title" className="text-xl font-black text-slate-950">匯入舊系統明細</h3>
            <p className="mt-1 break-words text-sm font-bold text-slate-600">{student.name} · 目前餘額不變</p>
          </div>
          <button type="button" onClick={cancel} disabled={saving} className={toolbarButton}>返回明細</button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input ref={input} type="file" aria-label="舊系統明細檔案" hidden onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) void readFile(selected);
            event.target.value = "";
          }} />
          <button type="button" onClick={() => input.current?.click()} disabled={saving || Boolean(progress)} className={toolbarButton}>
            <FileUp size={16} aria-hidden="true" />{file ? "更換檔案" : "選擇檔案"}
          </button>
          {file && <span className="min-w-0 break-all text-sm text-slate-600">{file.name}</span>}
          {!file && <span className="text-xs text-slate-500">Excel（.xlsx）、PDF、PNG、JPG、WebP</span>}
          {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className={toolbarButton}><ExternalLink size={15} aria-hidden="true" />查看原檔</a>}
        </div>
        {document && document.sheets.length > 1 && <label className="mt-3 block text-sm font-bold">工作表
          <select value={sheetIndex ?? ""} onChange={(event) => chooseSheet(event.target.value === "" ? null : Number(event.target.value))} disabled={saving} className="app-input mt-1 max-w-sm px-3 py-2 text-sm">
            <option value="">選擇要匯入的工作表</option>
            {document.sheets.map((sheet, index) => <option key={index} value={index}>{sheet.name}（{sheet.rows.length} 筆）</option>)}
          </select>
        </label>}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {progress && <div className="flex flex-wrap items-center justify-between gap-2 py-4"><p role="status" className="text-sm font-bold text-blue-700">{progress}</p>
          <button type="button" onClick={() => { pending.current?.abort(); pending.current = null; setProgress(""); }} className={toolbarButton}>取消讀取</button>
        </div>}
        {tooMany && <p role="alert" className="text-sm font-bold text-rose-700">這個工作表超過 {legacyLedgerMaxRows} 筆，請分成多個檔案匯入。</p>}
        {selectedSheet && !tooMany && <>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="font-black text-slate-900">核對匯入明細</h4>
              <p className="text-sm text-slate-600">共 {rows.length} 筆 · 已勾選 {included.length} 筆</p>
            </div>
            <button type="button" disabled={saving || rows.length >= legacyLedgerMaxRows} onClick={() => setRows((current) => [...current, { ...newLegacyLedgerDraft(), included: true }])} className={toolbarButton}><Plus size={16} aria-hidden="true" />新增一筆</button>
          </div>
          {document?.usedOcr && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm font-bold text-amber-900">文字辨識可能漏字或誤判正負號，請對照原檔核對。</p>}
          {selectedSheet.unrecognized > 0 && <p className="mb-3 text-sm font-bold text-amber-800">原檔有 {selectedSheet.unrecognized} 行未能辨識，請核對是否需要補上。</p>}
          {rows.length === 0 && <p className="py-3 text-sm text-slate-500">未辨識到明細。可以新增一筆，或更換檔案。</p>}
          {rows.length > 0 && <div className="divide-y divide-slate-200 border-y border-slate-200">
            {rows.map((row, index) => (
              <fieldset key={index} disabled={saving} className="grid min-w-0 grid-cols-2 gap-2 py-3 md:grid-cols-[2.5rem_minmax(10rem,1fr)_minmax(10rem,1.3fr)_minmax(5rem,.5fr)_minmax(6rem,.55fr)]">
                <legend className="sr-only">第 {index + 1} 筆</legend>
                <label className="col-span-2 flex items-center gap-1.5 text-xs font-bold text-slate-600 md:col-span-1 md:self-end md:pb-2.5">
                  <input type="checkbox" aria-label={`匯入第 ${index + 1} 筆`} checked={row.included} onChange={(event) => update(index, { included: event.target.checked })} className="h-4 w-4 shrink-0 accent-blue-600" />{index + 1}
                </label>
                {columnFields.map(([field, label, placeholder]) => <label key={field} className={`${field === "description" || field === "date" ? "col-span-2 md:col-span-1" : ""} min-w-0 text-xs font-bold text-slate-600`}>
                  {label}
                  <input type="text" value={row[field]} placeholder={placeholder} maxLength={field === "description" ? 500 : 40} onChange={(event) => update(index, { [field]: event.target.value })}
                    className="app-input mt-1 block min-h-10 min-w-0 px-2 py-2 text-sm font-normal" />
                </label>)}
                {row.included && reviewed[index].error && <p className="col-span-full text-xs font-bold text-rose-700">{reviewed[index].error}</p>}
              </fieldset>
            ))}
          </div>}
        </>}
      </div>

      <footer className="shrink-0 border-t border-slate-200 px-4 py-3 sm:px-6">
        {error && <p role="alert" className="mb-2 text-sm font-bold text-rose-700">{error}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-slate-600">
            {included.length > 0 && <p>勾選明細小計：<strong className="text-slate-900">{numberLabel(subtotal)}</strong></p>}
            {invalid > 0 && <p className="text-xs font-bold text-rose-700">{invalid} 筆待修正或取消勾選</p>}
          </div>
          <button type="button" onClick={() => void save()} disabled={saving || Boolean(progress) || !validRows.length || invalid > 0}
            className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 text-sm font-black text-white hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500">
            {saving ? "匯入中…" : `確認匯入${included.length ? ` ${included.length} 筆` : ""}`}
          </button>
        </div>
      </footer>
    </div>
  );
}

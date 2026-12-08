export const legacyLedgerMaxRows = 500;
export type LegacyLedgerKind = "excel" | "pdf" | "image";
export type LegacyLedgerDraft = { date: string; amount: string; description: string; balance: string };
export type LegacyLedgerRow = { occurred_at: string; amount: number; description: string; balance_after: number | null };
export type LegacyLedgerSheet = { name: string; rows: LegacyLedgerDraft[]; unrecognized: number };

const emptyDraft = (): LegacyLedgerDraft => ({ date: "", amount: "", description: "", balance: "" });
export const newLegacyLedgerDraft = emptyDraft;
const normalize = (value: string) => value.normalize("NFKC").replace(/[\u2212\u2010-\u2014]/g, "-");
const pad = (n: number) => String(n).padStart(2, "0");
const datePattern = /^(民國\s*)?(\d{2,4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:\s*[日號])?/u;
const timePattern = /^(上午|下午)?\s*(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?(?:\s*(AM|PM))?(?!\d|\s*:)/i;
const cleanRules = (line: string) => line.trim().replace(/^[|「」『』!_]+\s*/u, "").trim();

function readDatePrefix(text: string) {
  const date = datePattern.exec(text);
  if (!date || /^\d/.test(text.slice(date[0].length))) return null;
  const timeText = text.slice(date[0].length).replace(/^[\s|]+/, "").replace(/^T(?=\d)/, "");
  const time = timePattern.exec(timeText);
  return { date, time, rest: time ? timeText.slice(time[0].length) : timeText };
}

export function normalizeLegacyLedgerDate(value: string | Date) {
  const text = value instanceof Date && Number.isFinite(value.getTime())
    ? value.toISOString().slice(0, 19) : normalize(String(value)).trim();
  const parts = readDatePrefix(text);
  if (!parts || parts.rest.trim()) return null;
  const [, roc, rawYear, month, day] = parts.date;
  const year = Number(rawYear) + (roc || rawYear.length <= 3 ? 1911 : 0);
  const [, meridiemZh, hour = "0", minute = "0", second = "0", meridiemEn] = parts.time || [];
  let h = Number(hour);
  if (meridiemZh || meridiemEn) {
    if (h < 1 || h > 12) return null;
    h = h % 12 + (meridiemZh === "下午" || meridiemEn?.toUpperCase() === "PM" ? 12 : 0);
  }
  if (year < 1900 || year > 2100 || h > 23 || Number(minute) > 59 || Number(second) > 59) return null;
  const date = `${year}-${pad(Number(month))}-${pad(Number(day))}`;
  const instant = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) return null;
  return `${date} ${pad(h)}:${pad(Number(minute))}:${pad(Number(second))}`;
}

const numberPattern = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.0+)?";
const moneyPattern = new RegExp(`^([+-]?)\\s*(?:NT\\$|NTD\\s*|\\$)?\\s*(${numberPattern})\\s*元?$`, "i");
export function parseLegacyLedgerAmount(value: string) {
  let text = normalize(value).trim();
  const parentheses = /^\((.*)\)$/.exec(text);
  if (parentheses) text = parentheses[1].trim();
  const match = moneyPattern.exec(text);
  if (!match || (parentheses && match[1])) return null;
  const amount = Number(match[2].replaceAll(",", "")) * (parentheses || match[1] === "-" ? -1 : 1);
  return Number.isSafeInteger(amount) && Math.abs(amount) <= 2147483647 ? (amount || 0) : null;
}

export function validateLegacyLedgerDraft(draft: LegacyLedgerDraft, today: string) {
  const date = normalizeLegacyLedgerDate(draft.date);
  const amount = parseLegacyLedgerAmount(draft.amount);
  const description = draft.description.trim();
  const balance = draft.balance.trim() ? parseLegacyLedgerAmount(draft.balance) : null;
  if (!date || date.slice(0, 10) > today) return { error: "日期或時間不正確" } as const;
  if (amount === null) return { error: "金額須為整數" } as const;
  if (!description || description.length > 500 || description.includes("\0")) return { error: "請填寫 1 至 500 字的明細" } as const;
  if (draft.balance.trim() && balance === null) return { error: "舊餘額須為整數或留白" } as const;
  if (/^訂餐付款/u.test(description) && !/退款|退費/u.test(description) && amount > 0) return { error: "請核對餐費扣款的負號" } as const;
  if (/^儲值/u.test(description) && !/退款|退費|撤銷/u.test(description) && amount < 0) return { error: "請核對儲值的金額正負" } as const;
  return { row: { occurred_at: date.replace(" ", "T") + "+08:00", amount, description, balance_after: balance } } as const;
}

type Cell = string | number | boolean | Date | null | undefined;
const headers = {
  date: ["日期", "日期時間", "交易日期", "交易時間", "發生時間", "時間", "異動日期", "異動時間", "帳務日期", "入帳日期"],
  amount: ["金額", "交易金額", "異動金額", "收支金額", "收支", "款項"],
  description: ["說明", "明細", "明細內容", "內容", "摘要", "用途", "交易說明", "備註", "品項", "備註說明"],
  balance: ["餘額", "交易後餘額", "結餘", "交易餘額", "入帳後餘額", "舊系統餘額"],
};
const cellText = (value: Cell) => value instanceof Date ? (normalizeLegacyLedgerDate(value) || "") : String(value ?? "").trim();
const normalizedHeader = (value: Cell) => normalize(cellText(value)).replace(/\s|[():]/g, "").replace(/(?:新台幣|台幣|元|NT\$)$/i, "");
const summaryLine = /^(?:小計|合計|總計|筆數|頁碼|期初餘額|期末餘額|目前餘額|[0-9]+\s*\/\s*[0-9]+$)/u;
const readHeaders = (cells: Cell[]) => Object.fromEntries(Object.entries(headers).map(([key, names]) => [key, cells.findIndex((value) => names.includes(normalizedHeader(value)))])) as Record<keyof typeof headers, number>;
const hasLedgerHeaders = (columns: ReturnType<typeof readHeaders>) => columns.date >= 0 && columns.amount >= 0 && columns.description >= 0;

export function parseLegacyLedgerSheet(name: string, cells: Cell[][]): LegacyLedgerSheet | null {
  const start = cells.slice(0, 60).findIndex((row) => hasLedgerHeaders(readHeaders(row)));
  if (start < 0) return null;
  let columns = readHeaders(cells[start]);
  const rows: LegacyLedgerDraft[] = [];
  let unrecognized = 0;
  for (const cellsInRow of cells.slice(start + 1)) {
    if (!cellsInRow.some((cell) => cellText(cell))) continue;
    const repeated = readHeaders(cellsInRow);
    if (hasLedgerHeaders(repeated)) { columns = repeated; continue; }
    const date = cellText(cellsInRow[columns.date]);
    const amount = cellText(cellsInRow[columns.amount]);
    const description = cellText(cellsInRow[columns.description]);
    const balance = cellText(cellsInRow[columns.balance]);
    if (summaryLine.test(cellsInRow.map(cellText).find(Boolean) || "")) continue;
    if (!date && !(amount && description)) { unrecognized += 1; continue; }
    rows.push({ date: normalizeLegacyLedgerDate(date) || date, amount, description, balance });
  }
  return { name, rows, unrecognized };
}

const prefixAmount = new RegExp(`^(\\(?[+-]?\\s*(?:NT\\$|NTD\\s*|\\$)?\\s*${numberPattern}(?:\\s*元)?\\)?)(?=$|[^0-9.,:/-])`, "i");
const suffixAmount = new RegExp(`(?:^|\\s)(\\(?[+-]?\\s*(?:NT\\$|NTD\\s*|\\$)?\\s*${numberPattern}(?:\\s*元)?\\)?)$`, "i");
const removeRules = (value: string) => value.replace(/^[\s|「」]+|[\s|]+$/g, "");

type TextLayout = { amountFirst: boolean; hasBalance: boolean };

function readTextAmounts(rest: string, layout: TextLayout | null): Pick<LegacyLedgerDraft, "description" | "amount" | "balance"> {
  const cleaned = removeRules(rest);
  const noBalance = /[\s|]+未記錄$/u.test(cleaned);
  const value = cleaned.replace(/[\s|]+未記錄$/u, "");
  const prefix = prefixAmount.exec(value);
  if (layout?.amountFirst !== false && prefix && parseLegacyLedgerAmount(prefix[1]) !== null) {
    const remainder = removeRules(value.slice(prefix[0].length));
    const balance = layout?.hasBalance && !noBalance ? suffixAmount.exec(remainder) : null;
    if (balance && parseLegacyLedgerAmount(balance[1]) !== null) {
      return { amount: prefix[1].trim(), description: removeRules(remainder.slice(0, balance.index)), balance: balance[1].trim() };
    }
    return { amount: prefix[1].trim(), description: remainder, balance: "" };
  }
  const last = suffixAmount.exec(value);
  if (!layout?.amountFirst && last && parseLegacyLedgerAmount(last[1]) !== null) {
    const beforeLast = removeRules(value.slice(0, last.index));
    const prior = !noBalance && layout?.hasBalance !== false ? suffixAmount.exec(beforeLast) : null;
    if (prior && parseLegacyLedgerAmount(prior[1]) !== null && beforeLast.slice(0, prior.index).trim()) {
      return { description: removeRules(beforeLast.slice(0, prior.index)), amount: prior[1].trim(), balance: last[1].trim() };
    }
    return { description: beforeLast, amount: last[1].trim(), balance: "" };
  }
  return { description: value, amount: "", balance: "" };
}

export function parseLegacyLedgerText(text: string, name: string): LegacyLedgerSheet {
  const rows: LegacyLedgerDraft[] = [];
  let unrecognized = 0;
  let expectingTime = false;
  let layout: TextLayout | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = cleanRules(normalize(raw));
    if (!line || summaryLine.test(line)) continue;
    const compact = line.replace(/\s|\|/g, "");
    if (/^(?:交易|異動|帳務|入帳)?日期/u.test(compact)) {
      const amount = compact.search(/金額|收支|款項/u);
      const description = compact.search(/說明|明細|內容|摘要|備註|品項/u);
      if (amount >= 0 && description >= 0) {
        layout = { amountFirst: amount < description, hasBalance: /餘額|結餘/u.test(compact) };
        continue;
      }
    }
    const parts = readDatePrefix(line);
    if (parts) {
      const dateText = `${parts.date[0]}${parts.time ? ` ${parts.time[0].trim()}` : ""}`;
      rows.push({ date: normalizeLegacyLedgerDate(dateText) || dateText, ...readTextAmounts(parts.rest, layout) });
      expectingTime = !parts.time;
    } else if (expectingTime && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(line)) {
      const last = rows[rows.length - 1];
      const corrected = normalizeLegacyLedgerDate(last.date.slice(0, 10) + " " + line);
      if (corrected) last.date = corrected;
      else unrecognized += 1;
      expectingTime = false;
    } else if (rows.length || /\d/.test(line)) {
      // Never quietly promote an unrecognized physical line into a transaction.
      unrecognized += 1;
    }
  }
  return { name, rows, unrecognized };
}

type PdfItem = { str: string; transform: number[]; width: number };

export function parseLegacyLedgerPdfPage(items: PdfItem[], name: string): LegacyLedgerSheet {
  const lines: { y: number; items: PdfItem[] }[] = [];
  for (const item of items.filter((part) => part.str.trim()).sort((a, b) => b.transform[5] - a.transform[5])) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - item.transform[5]) < 3) last.items.push(item);
    else lines.push({ y: item.transform[5], items: [item] });
  }
  return parseLegacyLedgerText(lines.map(({ items: parts }) => {
    let end: number | undefined;
    return parts.sort((a, b) => a.transform[4] - b.transform[4]).map((part) => {
      const x = part.transform[4];
      const gap = end === undefined ? "" : x - end > 7 ? "\t" : x - end > 1.5 ? " " : "";
      end = x + part.width;
      return gap + part.str;
    }).join("");
  }).join("\n"), name);
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeLegacyLedgerDate, parseLegacyLedgerAmount, parseLegacyLedgerSheet, parseLegacyLedgerText, validateLegacyLedgerDraft,
} from "../src/lib/legacyLedger.ts";

test("spreadsheet columns are mapped by header, not by position or a wallet summary", () => {
  const sheet = parseLegacyLedgerSheet("帳務", [
    ["期末餘額", 583], ["說明", "交易日期", "舊系統餘額", "金額（元）"],
    ["儲值", new Date("2025-11-26T18:50:03Z"), 835, 835],
    ["金額調整", "114/12/07 下午3:05", 795, "－40"],
    ["合計", null, 795, 795],
  ]);
  assert.deepEqual(sheet.rows, [
    { description: "儲值", date: "2025-11-26 18:50:03", balance: "835", amount: "835" },
    { description: "金額調整", date: "2025-12-07 15:05:00", balance: "795", amount: "－40" },
  ]);
  assert.equal(parseLegacyLedgerSheet("無標題", [["名字", "小四"]]), null);
});

test("image text can contain table borders without using dates inside explanations", () => {
  const parsed = parseLegacyLedgerText([
    "日期　 | 金 額　 | 說明",
    "「2025-10-17 21:09:09 | -85 | 訂餐付款(2025-10-15晚餐)",
    "2025-11-26 18:50:03 | 835 | 儲值",
    "2026-01-15 19:03:39 | 確定是扣款但 OCR 未抓到金額",
    "應檢查這一行 55",
  ].join("\n"), "圖片");
  assert.deepEqual(parsed.rows.map((row) => [row.date, row.amount]), [
    ["2025-10-17 21:09:09", "-85"], ["2025-11-26 18:50:03", "835"], ["2026-01-15 19:03:39", ""],
  ]);
  assert.equal(parsed.unrecognized, 1);
});

test("PDF rows can use amount and balance at the end, with time on the next line", () => {
  const result = parseLegacyLedgerText("日期時間\t明細內容\t收支\t餘額\n2025/12/07\t晚餐\t-85\t1,120\n15:05:03\n2025/12/08\t午餐\t-95\t未記錄\n13:10", "PDF");
  assert.deepEqual(result.rows, [
    { date: "2025-12-07 15:05:03", description: "晚餐", amount: "-85", balance: "1,120" },
    { date: "2025-12-08 13:10:00", description: "午餐", amount: "-95", balance: "" },
  ]);
});

test("text headers distinguish quantities in descriptions from prices", () => {
  const result = parseLegacyLedgerText("日期 說明 金額\n2025/12/7 12 個鍋貼 -85\n2025/12/8 便當 12 -95", "PDF");
  assert.deepEqual(result.rows.map(({ description, amount, balance }) => [description, amount, balance]), [
    ["12 個鍋貼", "-85", ""], ["便當 12", "-95", ""],
  ]);
});

test("validation rejects corrupt dates, malformed money and unread negative signs", () => {
  assert.equal(normalizeLegacyLedgerDate("2026/02/29"), null);
  assert.equal(normalizeLegacyLedgerDate("2025-01-18T24:00:00"), null);
  assert.equal(normalizeLegacyLedgerDate("2025-01-18T14:03:77"), null);
  assert.equal(parseLegacyLedgerAmount("($1,035.00)"), -1035);
  assert.equal(parseLegacyLedgerAmount("−95元"), -95);
  assert.equal(parseLegacyLedgerAmount("1,12"), null);
  assert.equal(parseLegacyLedgerAmount("$12.50"), null);
  assert.equal(parseLegacyLedgerAmount(""), null);
  const draft = { date: "2025-10-17 21:09:09", amount: "-85", description: "訂餐付款(晚餐)", balance: "" };
  assert.deepEqual(validateLegacyLedgerDraft(draft, "2026-12-08").row, {
    occurred_at: "2025-10-17T21:09:09+08:00", amount: -85, description: "訂餐付款(晚餐)", balance_after: null,
  });
  assert.match(validateLegacyLedgerDraft({ ...draft, amount: "85" }, "2026-12-08").error, /負號/);
  assert.ok(validateLegacyLedgerDraft(draft, "2025-10-16").error);
});

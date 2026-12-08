import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import readExcel from "read-excel-file/node";
import writeExcel from "write-excel-file/node";
import { parseLegacyLedgerPdfPage, parseLegacyLedgerSheet } from "../src/lib/legacyLedger.ts";

const expected = [
  { date: "2025-12-07 15:05:03", description: "12 個鍋貼", amount: "-85", balance: "" },
  { date: "2025-12-08 13:10:00", description: "儲值", amount: "200", balance: "200" },
];

test("reads real XLSX dates, Chinese descriptions and money columns", async () => {
  const workbook = await writeExcel([
    ["日期時間", "明細內容", "收支金額", "舊系統餘額"],
    [{ value: new Date("2025-12-07T15:05:03Z"), type: Date, format: "yyyy-mm-dd hh:mm:ss" }, expected[0].description, -85, null],
    ["114/12/08 13:10", expected[1].description, 200, 200],
  ]).toBuffer();
  const [worksheet] = await readExcel(workbook);
  assert.deepEqual(parseLegacyLedgerSheet(worksheet.sheet, worksheet.data).rows, expected);
});

test("reads Chinese descriptions and columns from a real text PDF", async () => {
  const source = await PDFDocument.create();
  source.registerFontkit(fontkit);
  const bytes = await readFile(new URL("../public/fonts/NotoSansTC-Regular.otf", import.meta.url));
  const font = await source.embedFont(bytes, { subset: true });
  const page = source.addPage([570, 400]);
  const fields = [35, 155, 405, 480];
  [
    ["日期時間", "明細內容", "收支金額", "舊餘額"],
    ["2025/12/07", expected[0].description, "-85", "未記錄"],
    ["15:05:03"],
    ["2025/12/08 13:10", expected[1].description, "200", "200"],
  ].forEach((row, index) => row.forEach((cell, column) => {
    page.drawText(cell, { font, size: 11, x: fields[column], y: [360, 328, 315, 286][index] });
  }));
  const task = getDocument({ data: await source.save() });
  try {
    const pdf = await task.promise;
    const content = await (await pdf.getPage(1)).getTextContent();
    const result = parseLegacyLedgerPdfPage(content.items.filter((item) => "str" in item), "PDF");
    assert.deepEqual(result.rows, expected);
    assert.equal(result.unrecognized, 0);
  } finally {
    await task.destroy();
  }
});

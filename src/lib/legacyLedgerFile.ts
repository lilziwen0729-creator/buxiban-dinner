import {
  legacyLedgerMaxRows, parseLegacyLedgerPdfPage, parseLegacyLedgerSheet, parseLegacyLedgerText, validateLegacyLedgerDraft,
  type LegacyLedgerKind, type LegacyLedgerSheet,
} from "./legacyLedger";

const assets = "/vendor/ledger-import";
const maxFileSize = 15 * 1024 * 1024;
const maxPdfPages = 20;
export type LegacyLedgerFile = { kind: LegacyLedgerKind; mimeType: string; sheets: LegacyLedgerSheet[]; usedOcr: boolean };

function fileFormat(bytes: Uint8Array): { kind: LegacyLedgerKind; mimeType: string } {
  const start = new TextDecoder("ascii").decode(bytes.subarray(0, 12));
  if (start.startsWith("%PDF-")) return { kind: "pdf", mimeType: "application/pdf" };
  if (start.startsWith("PK\x03\x04")) return { kind: "excel", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  if (bytes[0] === 0x89 && start.slice(1, 4) === "PNG") return { kind: "image", mimeType: "image/png" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { kind: "image", mimeType: "image/jpeg" };
  if (start.startsWith("RIFF") && start.slice(8, 12) === "WEBP") return { kind: "image", mimeType: "image/webp" };
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("舊版 .xls 請先在 Excel 另存為 .xlsx，再匯入。");
  throw new Error("請選擇 Excel（.xlsx）、PDF、PNG、JPG 或 WebP。");
}

export async function readLegacyLedgerFile(file: File, today: string, signal: AbortSignal, status: (label: string) => void): Promise<LegacyLedgerFile> {
  if (!file.size) throw new Error("檔案沒有內容。");
  if (file.size > maxFileSize) throw new Error("每次可匯入 15 MB 以內的檔案。");
  const format = fileFormat(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  signal.throwIfAborted();
  if (format.kind === "excel") {
    status("讀取 Excel…");
    const { default: readExcel } = await import("read-excel-file/browser");
    const sheets = (await readExcel(file)).flatMap((sheet) => {
      const parsed = parseLegacyLedgerSheet(sheet.sheet, sheet.data);
      return parsed ? [parsed] : [];
    });
    signal.throwIfAborted();
    if (!sheets.length) throw new Error("找不到含「日期、金額、說明」欄位的工作表。");
    return { ...format, sheets, usedOcr: false };
  }

  let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | undefined;
  let rejectOcr: (reason?: unknown) => void = () => {};
  const ocrFailure = new Promise<never>((_, reject) => { rejectOcr = reject; });
  // The failure can arrive while PDF text is still being read.
  void ocrFailure.catch(() => {});
  const handleAbort = () => rejectOcr(new DOMException("已取消辨識", "AbortError"));
  signal.addEventListener("abort", handleAbort, { once: true });
  const usable = (sheet: LegacyLedgerSheet) => sheet.rows.filter((row) => validateLegacyLedgerDraft(row, today).row).length;
  const recognize = async (image: File | HTMLCanvasElement) => {
    signal.throwIfAborted();
    if (!worker) {
      status("載入文字辨識…");
      const { createWorker, PSM, OEM } = await import("tesseract.js");
      const pending = createWorker(["chi_tra", "eng"], OEM.LSTM_ONLY, {
        workerPath: `${assets}/ocr/worker.min.js`, corePath: `${assets}/ocr`, langPath: `${assets}/ocr`, workerBlobURL: false,
        logger: (event) => { if (event.status === "recognizing text" && !signal.aborted) status(`辨識文字 ${Math.round(event.progress * 100)}%`); },
        errorHandler: () => rejectOcr(new Error("無法辨識文字，請重試或改用清楚的圖片。")),
      });
      void pending.then((value) => { if (signal.aborted) void value.terminate(); }, () => {});
      worker = await Promise.race([pending, ocrFailure]);
      await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" }), ocrFailure]);
    }
    return (await Promise.race([worker.recognize(image), ocrFailure])).data.text;
  };

  const recognizeRows = async (image: ImageBitmap | HTMLCanvasElement, name: string) => {
    const scale = Math.min(1, 2600 / Math.max(image.width, image.height));
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("瀏覽器無法處理此圖片。");
    try {
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      // Clear faint ledger grid lines before OCR, leaving high-contrast text.
      for (let i = 0; i < pixels.data.length; i += 4) {
        const gray = 0.299 * pixels.data[i] + 0.587 * pixels.data[i + 1] + 0.114 * pixels.data[i + 2];
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = gray < 120 ? 0 : 255;
      }
      context.putImageData(pixels, 0, 0);
      const processed = parseLegacyLedgerText(await recognize(canvas), name);
      const processedCount = usable(processed);
      if (processedCount && processedCount === processed.rows.length && processed.unrecognized === 0) return processed;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const original = parseLegacyLedgerText(await recognize(canvas), name);
      return usable(original) > processedCount ? original : processed;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  try {
    if (format.kind === "image") {
      const original = await createImageBitmap(new Blob([file], { type: format.mimeType }));
      try {
        return { ...format, sheets: [await recognizeRows(original, "圖片明細")], usedOcr: true };
      } finally { original.close(); }
    }

    status("讀取 PDF…");
    const pdf = await import("pdfjs-dist");
    const pdfAssets = new URL(`${assets}/pdf/`, window.location.origin).href;
    pdf.GlobalWorkerOptions.workerSrc = `${pdfAssets}pdf.worker.min.mjs`;
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: `${pdfAssets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${pdfAssets}standard_fonts/`,
      wasmUrl: `${pdfAssets}wasm/`, iccUrl: `${pdfAssets}iccs/`, maxImageSize: 25_000_000, enableXfa: false,
    });
    const sheet: LegacyLedgerSheet = { name: "PDF 明細", rows: [], unrecognized: 0 };
    let usedOcr = false;
    try {
      const document = await Promise.race([task.promise, ocrFailure]);
      if (document.numPages > maxPdfPages) throw new Error(`PDF 每次可讀取 ${maxPdfPages} 頁，請先拆分檔案。`);
      for (let i = 1; i <= document.numPages; i += 1) {
        signal.throwIfAborted();
        status(`讀取 PDF 第 ${i}／${document.numPages} 頁…`);
        const page = await document.getPage(i);
        const content = await page.getTextContent();
        let parsed = parseLegacyLedgerPdfPage(content.items.filter((item) => "str" in item), sheet.name);
        if (!usable(parsed)) {
          usedOcr = true;
          const bounds = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(2, 1600 / Math.max(bounds.width, bounds.height)) });
          const canvas = window.document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const render = page.render({ canvas, viewport, annotationMode: pdf.AnnotationMode.DISABLE });
          try {
            await Promise.race([render.promise, ocrFailure]);
            parsed = await recognizeRows(canvas, sheet.name);
          } finally {
            render.cancel();
            canvas.width = 0;
            canvas.height = 0;
          }
        }
        sheet.rows.push(...parsed.rows);
        sheet.unrecognized += parsed.unrecognized + (parsed.rows.length ? 0 : 1);
        page.cleanup();
        if (sheet.rows.length > legacyLedgerMaxRows) throw new Error(`每次最多匯入 ${legacyLedgerMaxRows} 筆明細，請拆分檔案。`);
      }
    } finally {
      await task.destroy();
    }
    return { ...format, sheets: [sheet], usedOcr };
  } finally {
    signal.removeEventListener("abort", handleAbort);
    await worker?.terminate();
  }
}

import { copyFile, cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../public/vendor/ledger-import/", import.meta.url));
const pdf = dirname(require.resolve("pdfjs-dist/package.json"));
const tesseract = dirname(require.resolve("tesseract.js/package.json"));
const ocrRequire = createRequire(join(tesseract, "package.json"));
const core = dirname(ocrRequire.resolve("tesseract.js-core/package.json"));
const ocrPath = join(root, "ocr");
const pdfPath = join(root, "pdf");
await Promise.all([mkdir(ocrPath, { recursive: true }), mkdir(pdfPath, { recursive: true })]);

await Promise.all([
  copyFile(join(tesseract, "dist", "worker.min.js"), join(ocrPath, "worker.min.js")),
  copyFile(join(tesseract, "LICENSE.md"), join(ocrPath, "TESSERACT-LICENSE.md")),
  copyFile(join(core, "LICENSE"), join(ocrPath, "CORE-LICENSE")),
  ...["lstm", "simd-lstm", "relaxedsimd-lstm"].map((variant) => {
    const filename = `tesseract-core-${variant}.wasm.js`;
    return copyFile(join(core, filename), join(ocrPath, filename));
  }),
  ...["eng", "chi_tra"].map((lang) => {
    const location = dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`));
    const filename = `${lang}.traineddata.gz`;
    return copyFile(join(location, "4.0.0_best_int", filename), join(ocrPath, filename));
  }),
  copyFile(join(pdf, "build", "pdf.worker.min.mjs"), join(pdfPath, "pdf.worker.min.mjs")),
  copyFile(join(pdf, "LICENSE"), join(pdfPath, "LICENSE")),
  ...["cmaps", "standard_fonts", "wasm", "iccs"].map((directory) => cp(join(pdf, directory), join(pdfPath, directory), { recursive: true })),
]);

import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { version } = require("pdfjs-dist/package.json");
const source = require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
const dir = new URL("../public/", import.meta.url);
mkdirSync(dir, { recursive: true });
copyFileSync(source, new URL(`pdf.worker-${version}.min.mjs`, dir));

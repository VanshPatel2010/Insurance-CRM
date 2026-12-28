import { join } from "node:path";
import { GlobalFonts, PDFDocument } from "@napi-rs/canvas";
import { policyFields } from "@/lib/policyCsv";

// Serverless hosts may have no system fonts. Reuse the fonts shipped with PDF.js.
for (const weight of ["Regular", "Bold"]) {
  GlobalFonts.registerFromPath(join(process.cwd(), "node_modules/pdfjs-dist/standard_fonts",
    `LiberationSans-${weight}.ttf`), "PolicySans");
}

// A4 landscape. Pair related values so a phone or registration stays legible.
const columns = [
  ["Policy number", "Added (IST)", 125],
  ["Customer", "Contact number", 148],
  ["Registration", "Number", 105],
  ["Policy type", "Insurer", 146],
  ["Start date", "", 84],
  ["Expiry date", "", 84],
  ["Premium", "INR", 108],
] as const;

export function policyPdf(field: string, from: string, to: string) {
  const doc = new PDFDocument({ title: "Policy list" });
  const basis = field === "createdAt" ? "Date added (IST)" : field === "startDate" ? "Policy start" : "Policy expiry";
  let ctx: ReturnType<PDFDocument["beginPage"]>;
  let page = 0, y = 0, count = 0;

  function text(value: string, x: number, baseline: number, color: string, size = 10, bold = false) {
    ctx.font = `${bold ? "bold " : ""}${size}px PolicySans, Arial, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, baseline);
  }

  function nextPage() {
    if (page) doc.endPage();
    ctx = doc.beginPage(842, 595);
    text("Policy list", 21, 34, "#12384a", 19, true);
    text(`${basis}   /   ${from}  to  ${to}`, 21, 52, "#445f70");
    text(`Page ${++page}`, 753, 34, "#166575", 10, true);
    ctx.fillStyle = "#155f70";
    ctx.fillRect(21, 64, 800, 35);
    let x = 29;
    for (const [label, secondary, width] of columns) {
      text(label, x, 78, "#ffffff", 10, true);
      text(secondary, x, 91, "#dcf4f6", 9);
      x += width;
    }
    text("Confidential   /   Customer contact information", 21, 578, "#50697a", 9);
    y = 99;
  }

  function wrap(value: unknown, width: number) {
    const remaining = String(value ?? "").replace(/\s+/g, " ").trim() || "—";
    const lines: string[] = [];
    ctx.font = "10px PolicySans, Arial, sans-serif";
    let line = "";
    for (const char of remaining) {
      if (line && ctx.measureText(line + char).width > width - 16) {
        const split = line.lastIndexOf(" ");
        lines.push(split > 0 ? line.slice(0, split) : line);
        line = split > 0 ? line.slice(split + 1) : "";
      }
      line += char;
    }
    lines.push(line);
    return lines;
  }

  nextPage();
  return {
    add(row: Record<string, unknown>) {
      const r = policyFields(row);
      const cells = [[r.policy, r.added], [r.customer, r.phone], [r.registration],
        [r.type, r.insurer], [r.start], [r.expiry], [r.premium]];
      const lines = cells.map((values, i) => values.flatMap((value, j) =>
        wrap(value, columns[i][2]).map(label => ({ label, secondary: j > 0 }))));
      const length = Math.max(...lines.map(cell => cell.length));
      // Break between records unless an unusually long record exceeds a whole page.
      for (let start = 0; start < length; start += 37) {
        const height = Math.min(37, length - start) * 12 + 12;
        if (y + height > 562) nextPage();
        ctx.fillStyle = count % 2 ? "#edf5f7" : "#ffffff";
        ctx.fillRect(21, y, 800, height);
        let x = 29;
        lines.forEach((cell, i) => {
          cell.slice(start, start + 37).forEach(({ label, secondary }, j) =>
            text(label, x, y + 15 + j * 12, secondary ? "#395969" : "#132f41"));
          x += columns[i][2];
        });
        y += height;
      }
      count++;
    },
    finish() {
      doc.endPage();
      return doc.close();
    },
  };
}

import { maxServerPdfBytes as maxPdf } from "./reportLimits";
const maxRequest = maxPdf + 16384;

export class InvalidDocument extends Error {
  constructor(public status = 400) { super("Invalid extraction request"); }
}

// Enforce the limit even for chunked requests without a Content-Length.
export async function readDocument(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (!req.body || !/^multipart\/form-data;/i.test(type)) throw new InvalidDocument(415);
  if (Number(req.headers.get("content-length")) > maxRequest) throw new InvalidDocument(413);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxRequest) {
      await reader.cancel();
      throw new InvalidDocument(413);
    }
    parts.push(value);
  }
  const data = await new Response(Buffer.concat(parts), { headers: { "Content-Type": type } })
    .formData().catch(() => { throw new InvalidDocument(); });
  if (Array.from(data.keys()).length !== 1) throw new InvalidDocument();
  const text = data.get("text");
  if (typeof text === "string" && text.length <= 9000 && text.trim().length >= 50)
    return { text: text.trim() };
  const image = data.get("image");
  if (typeof image === "string" && image.length <= 4 * 1024 * 1024 &&
      image.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    const bytes = Buffer.from(image, "base64");
    if (bytes.length > 32 && bytes.readUIntBE(0, 3) === 0xffd8ff &&
        bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return { image };
  }
  const file = data.get("pdf");
  if (file && typeof file !== "string" && file.type === "application/pdf") {
    if (file.size > maxPdf) throw new InvalidDocument(413);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString() === "%PDF-" && bytes.subarray(-1024).includes("%%EOF")) return bytes;
  }
  throw new InvalidDocument();
}

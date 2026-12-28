import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/extract-policy/route";
import { readDocument } from "../extractionInput";
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "synthetic" } }) }));
vi.mock("@/lib/authOptions", () => ({ authOptions: {} }));
const limit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rateLimit", () => ({ extractionRateLimit: { limit } }));

const provider = vi.fn();
const text = "Synthetic insurance policy TEST-0001. Annual premium 200. PAN: XXXXX1111X";
function request(value: string | Blob, key = "text", duplicate = false) {
  const body = new FormData();
  body.append(key, value);
  if (duplicate) body.append(key, value);
  return new NextRequest("https://example.test/api/extract-policy", { method: "POST", body });
}
beforeEach(() => {
  limit.mockReset().mockResolvedValue({ success: true });
  provider.mockReset();
  vi.stubGlobal("fetch", provider);
  vi.stubEnv("POLICY_AI_PROVIDERS", "gemini,groq");
  vi.stubEnv("GEMINI_API_KEY", "synthetic-api-key");
  vi.stubEnv("GROQ_API_KEY", "synthetic-api-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("bounds input and rejects mixed, invalid or spoofed documents before AI", async () => {
  const oversized = request(text);
  oversized.headers.set("Content-Length", "9000000");
  expect((await POST(oversized)).status).toBe(413);
  for (const req of [request("a".repeat(9001)), request(text, "text", true),
    request("garbage", "image"), request(new Blob([text], { type: "application/pdf" }), "pdf")]) {
    expect((await POST(req)).status).toBe(400);
  }
  expect(provider).not.toHaveBeenCalled();
});
it("checks the actual byte count without trusting the length header", async () => {
  const req = request("x".repeat(6 * 1024 * 1024));
  req.headers.delete("Content-Length");
  await expect(readDocument(req)).rejects.toMatchObject({ status: 413 });
});
it("limits provider input and strips unexpected fields from the form response", async () => {
  const result = { customerName: "Example", agentId: "injected", details: {
    members: [{ name: "Example", bankAccount: "unknown" }], secret: "unknown",
  } };
  provider.mockResolvedValue(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] }));
  const response = await POST(request(text));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(provider.mock.calls[0][0]).not.toContain("synthetic-api-key");
  expect(provider.mock.calls[0][1].body).not.toContain("XXXXX1111X");
  const { data } = await response.json();
  expect(data.customerName).toBe("Example");
  expect(data.details.members).toEqual([{ name: "Example" }]);
  expect(data.agentId).toBeUndefined();
  expect(data.details.secret).toBeUndefined();
});
it("keeps provider failure details private and offers manual entry", async () => {
  provider.mockRejectedValue(new Error("synthetic-private-error"));
  const response = await POST(request(text));
  expect(response.status).toBe(503);
  expect(provider).toHaveBeenCalledTimes(2);
  const body = await response.json();
  expect(body.fallbackToManual).toBe(true);
  expect(JSON.stringify(body)).not.toContain("synthetic-private-error");
});

it("stops before sending policy data when the limiter times out", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.invalid");
  limit.mockResolvedValueOnce({ success: true, reason: "timeout" });
  const response = await POST(request(text));
  expect(response.status).toBe(503);
  expect(provider).not.toHaveBeenCalled();
});

it("never falls back to a non-approved provider", async () => {
  vi.stubEnv("POLICY_AI_PROVIDERS", "gemini");
  provider.mockRejectedValue(new Error("offline"));
  expect((await POST(request(text))).status).toBe(503);
  expect(provider).toHaveBeenCalledTimes(1);
  vi.stubEnv("POLICY_AI_PROVIDERS", "");
  expect((await POST(request(text))).status).toBe(503);
  expect(provider).toHaveBeenCalledTimes(1);
});
it("keeps scans local to the CRM server without image approval", async () => {
  vi.stubEnv("POLICY_AI_ALLOW_IMAGES", "false");
  const image = Buffer.from([255, 216, 255, ...new Array(32).fill(0), 255, 217]).toString("base64");
  expect((await POST(request(image, "image"))).status).toBe(503);
  expect(provider).not.toHaveBeenCalled();
});

it("explains missing approval without sending policy data or logging secrets", async () => {
  vi.stubEnv("POLICY_AI_PROVIDERS", undefined);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const res = await POST(request(text));
    expect(await res.json()).toMatchObject({ code: "NOT_CONFIGURED", fallbackToManual: true });
    expect(provider).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([["[policy-extraction]", "NOT_CONFIGURED"]]);
  } finally {
    warn.mockRestore();
  }
});

it("preserves the approved provider's rate limit when the other is disabled", async () => {
  vi.stubEnv("POLICY_AI_PROVIDERS", "gemini");
  provider.mockResolvedValue(new Response(null, { status: 429 }));
  expect(await (await POST(request(text))).json()).toMatchObject({ code: "PROVIDER_LIMIT" });
  expect(provider).toHaveBeenCalledTimes(1);
});

it("uses the approved fallback when the primary fails", async () => {
  provider.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: '{"customerName":"Synthetic"}' } }] })
  );
  expect(await (await POST(request(text))).json()).toMatchObject({ success: true, provider: "groq-text" });
});

it("reports disabled scans separately from missing providers", async () => {
  vi.stubEnv("POLICY_AI_ALLOW_IMAGES", undefined);
  const image = Buffer.from([255, 216, 255, ...new Array(32).fill(0), 255, 217]).toString("base64");
  expect(await (await POST(request(image, "image"))).json()).toMatchObject({ code: "SCANS_DISABLED" });
  expect(provider).not.toHaveBeenCalled();
});

it("renders an approved image-only PDF with the PDF.js canvas and mocked AI", async () => {
  const { PDFDocument } = await import("@napi-rs/canvas");
  const doc = new PDFDocument();
  doc.beginPage(150, 150).fillRect(10, 10, 50, 50);
  doc.endPage();
  const pdf = new Blob([new Uint8Array(doc.close())], { type: "application/pdf" });
  vi.stubEnv("POLICY_AI_ALLOW_IMAGES", "true");
  provider.mockResolvedValue(Response.json({
    candidates: [{ content: { parts: [{ text: '{"customerName":"Synthetic"}' }] } }],
  }));
  const result = await POST(request(pdf, "pdf"));
  expect(await result.json()).toMatchObject({ success: true, provider: "gemini-vision" });
  expect(provider).toHaveBeenCalledTimes(1);
});

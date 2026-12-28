import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST, GET as paymentDetail } from "@/app/api/customers/[id]/payments/route";
import { DELETE } from "@/app/api/customers/[id]/route";
import { GET, POST as create } from "@/app/api/customers/route";
import { PATCH } from "@/app/api/family-groups/[id]/route";
import { todayIndia } from "../customerPayments";

const db = vi.hoisted(() => ({
  report: vi.fn(), session: vi.fn(), read: vi.fn(), write: vi.fn(), remove: vi.fn(), exists: vi.fn(),
  create: vi.fn(), updateFamily: vi.fn(), count: vi.fn(), find: vi.fn(),
}));
vi.mock("@/lib/rateLimit", () => ({ reportRateLimit: { limit: db.report } }));
vi.mock("next-auth", () => ({ getServerSession: db.session }));
vi.mock("@/lib/authOptions", () => ({ authOptions: {} }));
vi.mock("@/lib/mongodb", () => ({ connectDB: vi.fn() }));
vi.mock("@/models/Customer", () => ({ default: {
  schema: { path: () => true }, findOne: db.read, findOneAndUpdate: db.write, findOneAndDelete: db.remove, exists: db.exists,
  create: db.create, countDocuments: db.count, find: db.find,
} }));
vi.mock("@/models/Company", () => ({ default: { findOne: async () => ({ _id: "test-company" }) } }));
vi.mock("@/models/FamilyGroup", () => ({ default: { findOneAndUpdate: db.updateFamily } }));
const id = "b".repeat(24);
const agentId = "a".repeat(24);
const context = { params: Promise.resolve({ id }) };
const input = { kind: "advance", amount: "150.01", date: todayIndia(), due: todayIndia(), note: "", revision: 0 };
const req = (body: object) => new NextRequest("http://localhost/api/customers", {
  method: "POST", body: JSON.stringify(body),
});
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.resetAllMocks();
  db.session.mockResolvedValue({ user: { id: agentId } });
  db.read.mockReturnValue({ select: () => ({ lean: async () => ({ _id: id }) }) });
});

describe("payment and contact boundaries", () => {
  it("requires a session for writes", async () => {
    db.session.mockResolvedValue(null);
    expect((await POST(req(input), context)).status).toBe(401);
    expect((await PATCH(req({ primaryPhone: "" }), context)).status).toBe(401);
    expect(db.write).not.toHaveBeenCalled();
  });
  it("scopes writes to the agent and rejects a concurrent duplicate", async () => {
    db.write.mockImplementationOnce((_, update) => ({ lean: async () => update.$set }))
      .mockReturnValueOnce({ lean: async () => null });
    expect((await POST(req(input), context)).status).toBe(201);
    expect(db.write.mock.calls[0][0]).toEqual({ _id: id, agentId, "customerAccount.revision": { $exists: false } });
    expect((await POST(req(input), context)).status).toBe(409);
    expect((await POST(req({ ...input, revision: 3 }), context)).status).toBe(409);
    expect(db.write).toHaveBeenCalledTimes(2);
  });
  it("never reports success if the stored payment is missing", async () => {
    db.write.mockReturnValue({ lean: async () => ({ _id: id }) });
    expect((await POST(req(input), context)).status).toBe(500);
  });
  it("rejects deletion of a policy with an outstanding balance", async () => {
    db.remove.mockResolvedValue(null);
    db.exists.mockResolvedValue(true);
    expect((await DELETE(req({}), context)).status).toBe(409);
    expect(db.remove).toHaveBeenCalledWith({ _id: id, agentId, referredById: null, "customerAccount.balance": { $exists: false }, "customerAccount.revision": { $exists: false } });
  });
  it("updates only the family phone in the authenticated account", async () => {
    db.updateFamily.mockReturnValue({ lean: async () => ({ _id: id }) });
    expect((await PATCH(req({ primaryPhone: "000 000 0000", agentId: "other" }), context)).status).toBe(200);
    expect(db.updateFamily.mock.calls[0][0]).toEqual({ _id: id, agentId });
    expect(db.updateFamily.mock.calls[0][1].$set.primaryPhone).toBe("0000000000");
  });
  it("filters due balances before paging", async () => {
    const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]) };
    db.find.mockReturnValue(query);
    await GET(new NextRequest("http://localhost/api/customers?payments=due&page=2&limit=20"));
    expect(db.count).toHaveBeenCalledWith({ agentId, "customerAccount.balance": { $gt: 0 },
      "customerAccount.due": { $lte: todayIndia() } });
    expect(query.skip).toHaveBeenCalledWith(20);
    await GET(new NextRequest("http://localhost/api/customers?payments=all"));
    expect(db.count).toHaveBeenLastCalledWith({ agentId, "customerAccount.revision": { $gt: 0 } });
    await GET(new NextRequest("http://localhost/api/customers?payments=pending"));
    expect(db.count).toHaveBeenLastCalledWith({ agentId, "customerAccount.balance": { $gt: 0 } });
  });
  it("saves a new advance in the policy insert and ignores supplied account totals", async () => {
    db.read.mockResolvedValue(null);
    db.create.mockImplementation(async data => ({ ...data, _id: id }));
    const result = await create(req({ type: "motor", customerName: "Test", phone: "0000000000",
      companyId: id, policyNumber: "TEST", premiumAmount: "200", startDate: "2026-01-01", endDate: "2027-01-01",
      initialAdvance: input, customerAccount: { balance: 1 } }));
    expect(result.status).toBe(201);
    expect(db.create.mock.calls[0][0].customerAccount.balance).toBe(15001);
    expect(db.create.mock.calls[0][0].details.initialAdvance).toBeUndefined();
  });
});

describe("payment retries and reconciliation", () => {
  const first = { ...input, clientRequestId: "attempt-1" };
  async function savedPayment() {
    db.write.mockImplementationOnce((_, update) => ({ lean: async () => update.$set }));
    const result = await POST(req(first), context);
    expect(result.status).toBe(201);
    const customerAccount = await result.json();
    db.read.mockReturnValue({ select: () => ({ lean: async () => ({ customerAccount }) }) });
    return customerAccount;
  }

  it("returns the stored result after a lost response and rejects a changed intent", async () => {
    const account = await savedPayment();
    const replay = await POST(req(first), context);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(account);
    for (const change of [{ amount: "5" }, { revision: 1 }, { note: "different" }, { kind: "receipt" }]) {
      expect((await POST(req({ ...first, ...change }), context)).status).toBe(409);
    }
    expect(db.write).toHaveBeenCalledTimes(1);
  });

  it("rechecks the winning write when two identical submissions race", async () => {
    await savedPayment();
    db.read.mockReturnValueOnce({ select: () => ({ lean: async () => ({}) }) });
    db.write.mockReturnValueOnce({ lean: async () => null });
    expect((await POST(req(first), context)).status).toBe(200);
    expect(db.read).toHaveBeenLastCalledWith({ _id: id, agentId });
  });

  it("blocks deletion and writes on a falsely settled account", async () => {
    const account = await savedPayment();
    expect((await DELETE(req({}), context)).status).toBe(409);
    account.balance = 0;
    account.due = "";
    expect((await DELETE(req({}), context)).status).toBe(409);
    expect((await POST(req({ ...input, revision: 1 }), context)).status).toBe(409);
    expect(db.remove).not.toHaveBeenCalled();
    expect(db.write).toHaveBeenCalledTimes(1);
  });
});

describe("policy exports and list ordering", () => {
  it("uses a deterministic newest-first order except in the explicit follow-up queue", async () => {
    const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]) };
    db.find.mockReturnValue(query);
    for (const suffix of ["", "?payments=pending", "?payments=due&order=due"])
      await GET(new NextRequest("http://localhost/api/customers" + suffix));
    expect(query.sort.mock.calls).toEqual([[{ createdAt: -1, _id: -1 }], [{ createdAt: -1, _id: -1 }],
      [{ "customerAccount.due": 1, _id: 1 }]]);
  });

  it("exports all matching pages with scoped filters, India dates and escaped cells", async () => {
    let index = 0;
    const cursor = { close: vi.fn(), next: async () => index++ < 24 ? {
      createdAt: new Date("2026-12-25T18:30:00Z"), customerName: ' =CMD,"test"', phone: "+91 0000000000", type: "motor",
      details: { registrationNumber: "GJ01TEST0000", engineNumber: "hidden" },
      companyId: { name: "Example" }, policyNumber: "P-" + index,
    } : null };
    const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(), lean: vi.fn().mockReturnThis(), cursor: () => cursor };
    db.find.mockReturnValue(query);
    const response = await GET(new NextRequest("http://localhost/api/customers?format=csv&dateField=createdAt&from=2026-12-26&to=2026-12-26&type=motor&page=2&agentId=other"));
    const content = await response.text();
    expect(db.find.mock.calls[0][0].$and).toEqual([{ agentId, type: "motor" }, { createdAt: {
      $gte: new Date("2026-12-25T18:30:00Z"), $lte: new Date("2026-12-26T18:29:59.999Z"),
    } }]);
    expect(content.trim().split("\r\n")).toHaveLength(25);
    expect(content).toContain('"2026-12-26","P-24"');
    expect(content).toContain("' =CMD,\"\"test\"\"");
    expect(content).toContain("Contact number,Registration number");
    expect(content).toContain("'+91 0000000000");
    expect(content).toContain("GJ01TEST0000");
    expect(content).not.toContain("hidden");
    expect(cursor.close).toHaveBeenCalled();
  });
  it("rejects invalid ranges and fields", async () => {
    for (const query of ["dateField=startDate&from=2026-02-30", "dateField=endDate&from=2027-01-01", "dateField=agentId&from=2026-01-01"]) {
      const response = await GET(new NextRequest("http://localhost/api/customers?format=csv&to=2026-12-26&" + query));
      expect(response.status).toBe(400);
    }
    expect(db.find).not.toHaveBeenCalled();
  });
});

it("selects only the signed-in agent's payment fields for the standalone page", async () => {
  const select = vi.fn().mockReturnValue({ lean: async () => ({ _id: id }) });
  db.read.mockReturnValue({ select });
  const response = await paymentDetail(req({}), context);
  expect(response.status).toBe(200);
  expect(db.read).toHaveBeenCalledWith({ _id: id, agentId });
  expect(select).toHaveBeenCalledWith("customerName policyNumber type customerAccount");
});

it("downloads a multipage PDF with contact and motor registration, excluding unrelated fields", async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({
    customerName: "Example Customer", phone: "+91 0000000000", policyNumber: "TEST-" + (i + 1),
    type: i === 1 ? "medical" : "motor", premiumAmount: "12000", startDate: "2026-01-01",
    details: { registrationNumber: i === 1 ? "STALE" : "GJ01TEST0000", engineNumber: "PRIVATE" },
  }));
  const cursor = { next: async () => rows.shift() ?? null, close: vi.fn() };
  const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
    populate: vi.fn().mockReturnThis(), lean: vi.fn().mockReturnThis(), cursor: () => cursor };
  db.find.mockReturnValue(query);
  const url = "http://localhost/api/customers?format=pdf&dateField=startDate&from=2026-01-01&to=2026-01-01";
  const response = await GET(new NextRequest(url));
  expect(response.headers.get("content-type")).toBe("application/pdf");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(query.select.mock.calls[0][0]).toContain("phone details.registrationNumber");
  expect(db.find.mock.calls[0][0].$and[0]).toEqual({ agentId });
  expect(cursor.close).toHaveBeenCalledOnce();
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(await response.arrayBuffer()) });
  try {
    const doc = await task.promise;
    expect(doc.numPages).toBeGreaterThan(1);
    let content = "";
    for (let page = 1; page <= doc.numPages; page++) {
      const result = await (await doc.getPage(page)).getTextContent();
      const text = result.items.map(item => "str" in item ? item.str : "").join(" ").replace(/[\s\x01]/g, "");
      expect(text).toContain("Contactnumber");
      expect(text).toContain("RegistrationNumber");
      content += text;
    }
    expect(content.match(/GJ01TEST0000/g)).toHaveLength(25);
    expect(content.match(/\+910000000000/g)).toHaveLength(26);
    expect(content).toContain("TEST-26");
    expect(content).not.toMatch(/STALE|PRIVATE/);
  } finally { await task.destroy(); }
  expect((await GET(new NextRequest(url))).status).toBe(204);
});

it("rejects oversized reports before opening a cursor", async () => {
  db.count.mockResolvedValue(1001);
  const url = "http://localhost/api/customers?format=pdf&dateField=startDate&from=2026-01-01&to=2026-12-31";
  expect((await GET(new NextRequest(url))).status).toBe(413);
  expect(db.find).not.toHaveBeenCalled();
});

it("blocks downloads on limiter failure or exhausted quota before reading records", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.invalid");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "synthetic");
  const url = "http://localhost/api/customers?format=csv&dateField=endDate&from=2026-01-01&to=2026-12-31";
  db.report.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ success: true, reason: "timeout" })
    .mockResolvedValueOnce({ success: false });
  for (const status of [503, 503, 429]) expect((await GET(new NextRequest(url))).status).toBe(status);
  expect(db.count).not.toHaveBeenCalled();
  expect(db.find).not.toHaveBeenCalled();
});

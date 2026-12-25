import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/customers/[id]/payments/route";
import { DELETE } from "@/app/api/customers/[id]/route";
import { GET, POST as create } from "@/app/api/customers/route";
import { PATCH } from "@/app/api/family-groups/[id]/route";
import { todayIndia } from "../customerPayments";

const db = vi.hoisted(() => ({
  session: vi.fn(), read: vi.fn(), write: vi.fn(), remove: vi.fn(), exists: vi.fn(),
  create: vi.fn(), updateFamily: vi.fn(), count: vi.fn(), find: vi.fn(),
}));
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
beforeEach(() => {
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
    expect(db.remove).toHaveBeenCalledWith({ _id: id, agentId, "customerAccount.balance": { $not: { $gt: 0 } } });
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

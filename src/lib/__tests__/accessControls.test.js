import { vi, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, PUT } from "@/app/api/admin/agents/route";
import { PUT as updateClaim } from "@/app/api/claims/[id]/route";
import { agentFields } from "@/server/agentView";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), connect: vi.fn(), list: vi.fn(), read: vi.fn(), update: vi.fn(),
}));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/authOptions", () => ({ authOptions: {} }));
vi.mock("@/lib/mongodb", () => ({ connectDB: mocks.connect }));
vi.mock("@/lib/aiExtraction", () => ({ extractPolicyData: vi.fn() }));
vi.mock("@/lib/rateLimit", () => ({ extractionRateLimit: {} }));
vi.mock("@/models/Agent", () => ({ default: { find: mocks.list, findById: mocks.read } }));
vi.mock("@/models/Claim", () => ({ default: { findOneAndUpdate: mocks.update } }));

const routes = import.meta.glob("../../app/api/**/route.ts");
const id = "a".repeat(24);
const other = "b".repeat(24);
const context = { params: Promise.resolve({ id: other }) };
const request = body => new NextRequest("http://localhost/", { method: "PUT", body: JSON.stringify(body) });
beforeEach(() => vi.resetAllMocks());

for (const [name, load] of Object.entries(routes)) {
  if (name.includes("/auth/") || name.includes("/health/")) continue;
  const endpoints = await load();
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
    if (!endpoints[method]) continue;
    it(`rejects anonymous ${method} ${name} before database access`, async () => {
      mocks.session.mockResolvedValue(null);
      const response = await endpoints[method](request({}), context);
      expect([401, 403]).toContain(response.status);
      expect(mocks.connect).not.toHaveBeenCalled();
    });
  }
}

for (const handler of [GET, PUT]) {
  it(`requires administrator for ${handler.name}`, async () => {
    mocks.session.mockResolvedValue({ user: { id, isAdmin: false } });
    expect((await handler(request({ agentId: other }))).status).toBe(403);
    expect(mocks.connect).not.toHaveBeenCalled();
  });
  it(`redacts recovery and credential fields from admin ${handler.name}`, async () => {
    mocks.session.mockResolvedValue({ user: { id, isAdmin: true } });
    const record = {
      _id: other, name: "Synthetic", password: "test", verificationToken: "test",
      resetPasswordToken: "test", resetPasswordExpires: new Date(), verificationTokenExpires: new Date(),
      sessionVersion: 3, unknownPrivateField: "test", isModified: () => false, save: vi.fn(),
    };
    const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), lean: async () => [record] };
    mocks.list.mockReturnValue(query);
    mocks.read.mockResolvedValue(record);
    const response = await handler(request({ agentId: other, subscriptionTier: "basic" }));
    expect(response.status).toBe(200);
    const data = await response.json();
    const actual = data.agents?.[0] ?? data.agent;
    expect(actual.name).toBe("Synthetic");
    expect(Object.keys(actual).filter(key => !agentFields.includes(key))).toEqual([]);
    expect(JSON.stringify(actual)).not.toMatch(/password|token|sessionVersion/i);
  });
}
it.each(["agentId", "customerId", "notes", "_id"])("protects claim field %s", async field => {
  mocks.session.mockResolvedValue({ user: { id } });
  expect((await updateClaim(request({ [field]: other }), context)).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});
it("scopes both the claim update and customer lookup to the current agent", async () => {
  mocks.session.mockResolvedValue({ user: { id } });
  const query = { populate: vi.fn().mockReturnThis(), lean: async () => null };
  mocks.update.mockReturnValue(query);
  expect((await updateClaim(request({ status: "Filed" }), context)).status).toBe(404);
  expect(mocks.update.mock.calls[0][0]).toEqual({ _id: other, agentId: id });
  expect(query.populate.mock.calls[0][0].match).toEqual({ agentId: id });
});

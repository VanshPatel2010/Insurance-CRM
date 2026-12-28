import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/referrals/[id]/payments/route";

import mongoose from "mongoose";
const db = vi.hoisted(() => ({ lock: vi.fn(), lookup: vi.fn(), create: vi.fn(), find: vi.fn() }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "agent" } }) }));
vi.mock("@/lib/authOptions", () => ({ authOptions: {} }));
vi.mock("@/lib/mongodb", () => ({ connectDB: vi.fn() }));
vi.mock("@/models/ReferralMember", () => ({ default: { updateOne: db.lock } }));
vi.mock("@/models/Customer", () => ({ default: { find: () => ({ lean: async () => [] }) } }));
vi.mock("@/models/ReferralPayment", () => ({ default: {
  findOne: db.lookup, create: db.create, find: db.find, countDocuments: async () => 0,
} }));
const id = "a".repeat(24);
const context = { params: Promise.resolve({ id }) };
const data = { clientRequestId: "retry", amount: 10.01, direction: "sent", mode: "upi", date: "2025-01-01" };
const existing = { ...data, referralId: id, date: new Date(data.date) };
const submit = (changes = {}) => POST(new NextRequest("https://example.test", {
  method: "POST", body: JSON.stringify({ ...data, ...changes }),
}), context);

beforeEach(() => {
  vi.resetAllMocks();
  db.lock.mockResolvedValue({ matchedCount: 1 });
  vi.spyOn(mongoose.connection, "transaction").mockImplementation(async callback => callback({} as mongoose.ClientSession));
  db.lookup.mockReturnValue({ lean: async () => existing });
  db.find.mockReturnValue({ lean: async () => [] });
});
it("matches retries against the referral and the original details", async () => {
  expect((await submit()).status).toBe(200);
  expect(db.lookup).toHaveBeenCalledWith({ agentId: "agent", clientRequestId: "retry" });
  expect((await submit({ amount: 9 })).status).toBe(409);
  db.lookup.mockReturnValueOnce({ lean: async () => ({ ...existing, referralId: "other" }) });
  expect((await submit()).status).toBe(409);
  db.lookup.mockReturnValueOnce({ lean: async () => ({ ...existing, voidedAt: new Date() }) });
  expect((await submit()).status).toBe(409);
  expect(db.create).not.toHaveBeenCalled();
});
it("recovers the concurrent winner on a unique index conflict", async () => {
  db.lookup.mockReturnValueOnce({ lean: async () => null });
  db.lookup.mockReturnValueOnce({ session: vi.fn(), lean: async () => null });
  db.create.mockRejectedValueOnce({ code: 11000 });
  expect((await submit()).status).toBe(200);
  expect(db.create).toHaveBeenCalledTimes(1);
});
it("rejects invalid dates, request keys and ambiguous amounts", async () => {
  for (const change of [{ date: "2025-02-29" }, { amount: true }, { amount: 1e-7 },
    { amount: "12.001" }, { clientRequestId: "x".repeat(101) }, { note: {} }]) {
    expect((await submit(change)).status).toBe(400);
  }
  expect(db.lookup).not.toHaveBeenCalled();
});
it("filters one full India day including both boundaries", async () => {
  db.find.mockReturnValue({ sort: vi.fn().mockReturnThis(), skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), lean: async () => [] });
  await GET(new NextRequest("https://example.test?from=2025-01-01&to=2025-01-01"), context);
  expect(db.find.mock.calls[0][0].date).toEqual({
    $gte: new Date("2024-12-31T18:30:00Z"), $lte: new Date("2025-01-01T18:29:59.999Z"),
  });
});

it("does not insert after a transaction retry sees a new balance", async () => {
  db.find.mockReturnValueOnce({ lean: async () => [existing] });
  expect((await submit({ clientRequestId: undefined, expectedBalance: 0 })).status).toBe(409);
  expect(db.lock).toHaveBeenCalledWith({ _id: id, agentId: "agent" }, { $inc: { ledgerRevision: 1 } }, { session: {} });
  expect(db.create).not.toHaveBeenCalled();
});
it("fails closed if transactions are unavailable", async () => {
  db.lock.mockRejectedValueOnce(new Error("unavailable"));
  expect((await submit({ clientRequestId: undefined })).status).toBe(503);
  expect(db.create).not.toHaveBeenCalled();
});

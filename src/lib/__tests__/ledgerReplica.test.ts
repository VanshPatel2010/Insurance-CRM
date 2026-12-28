import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/referrals/[id]/payments/route";
import { POST as voidPayment } from "@/app/api/referrals/[id]/payments/[paymentId]/void/route";
import ReferralMember from "@/models/ReferralMember";
import ReferralPayment from "@/models/ReferralPayment";
import { POST as createPolicy } from "@/app/api/customers/route";
import { PUT as updatePolicy, DELETE as deletePolicy } from "@/app/api/customers/[id]/route";
import Company from "@/models/Company";
import Customer from "@/models/Customer";
import { referralTransaction } from "@/server/referralTransaction";

const auth = vi.hoisted(() => ({ id: "a".repeat(24) }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: auth }) }));
vi.mock("@/lib/authOptions", () => ({ authOptions: {} }));
vi.mock("@/lib/mongodb", () => ({ connectDB: async () => mongoose.connection }));

// This test never uses the app URI. Only use a dedicated, disposable local replica.
const port = process.env.LOCAL_TEST_MONGO_PORT;
describe.skipIf(!port)("local replica set", () => {
  const name = "synthetic_" + randomUUID().replaceAll("-", "");
  const id = new mongoose.Types.ObjectId().toString();
  const params = Promise.resolve({ id });
  const request = (body: object) => new NextRequest("http://localhost", {
    method: "POST", body: JSON.stringify(body),
  });
  const post = (clientRequestId: string, expectedBalance = 0) => POST(request({
    direction: "sent", date: "2025-01-01", mode: "upi", amount: 10.01, expectedBalance, clientRequestId,
  }), { params });

  beforeAll(async () => {
    if (!port || !/^\d{1,5}$/.test(port)) throw new Error("Expected local port");
    await mongoose.connect(`mongodb://127.0.0.1:${port}/${name}?directConnection=true`, {
      serverSelectionTimeoutMS: 3500,
    });
    await Promise.all([ReferralPayment.init(), ReferralMember.init(), Customer.init()]);
    await ReferralMember.create({ _id: id, name: "Synthetic", agentId: auth.id });
  }, 20000);

  afterAll(async () => {
    if (mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("serializes competing writes, deduplicates retries and prevents a double void", async () => {
    const indexes = await ReferralPayment.collection.indexes();
    expect(indexes.some(i => i.unique && i.key.agentId && i.key.clientRequestId)).toBe(true);
    const pair = await Promise.all([post("first"), post("second")]);
    expect(pair.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await ReferralPayment.countDocuments()).toBe(1);
    const saved = await ReferralPayment.findOne().lean();
    expect((await post(saved!.clientRequestId)).status).toBe(200);
    const voidOnce = () => voidPayment(request({ reason: "Test correction" }), {
      params: Promise.resolve({ id, paymentId: String(saved!._id) }),
    });
    const voids = await Promise.all([voidOnce(), voidOnce()]);
    expect(voids.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await ReferralPayment.countDocuments({ voidedAt: null })).toBe(0);
    const same = await Promise.all([post("same"), post("same")]);
    expect(same.map(r => r.status).sort()).toEqual([200, 201]);
    expect(await ReferralPayment.countDocuments({ voidedAt: null })).toBe(1);
  }, 20000);

  it("includes policy creation, referral reassignment and deletion in the write lock", async () => {
    const company = await Company.create({ agentId: auth.id, name: "Synthetic", normalizedName: "synthetic" });
    const other = await ReferralMember.create({ agentId: auth.id, name: "Second" });
    const previous = await ReferralMember.findById(id).lean();
    const policy = { type: "motor", phone: "0000000000", customerName: "Test", policyNumber: "TEST",
      startDate: "2026-01-01", endDate: "2026-12-31", premiumAmount: "200", companyId: String(company._id),
      commissionType: "flat", commissionValue: "20", referredById: id };
    const result = await createPolicy(request(policy));
    expect(result.status).toBe(201);
    const context = { params: Promise.resolve({ id: (await result.json())._id }) };
    const edit = await updatePolicy(request({ ...policy, referredById: String(other._id) }), context);
    expect(edit.status).toBe(200);
    expect((await ReferralMember.findById(id).lean())!.ledgerRevision).toBe(previous!.ledgerRevision + 2);
    expect((await deletePolicy(request({}), context)).status).toBe(200);
    expect((await ReferralMember.findById(other._id).lean())!.ledgerRevision).toBe(2);
    expect(await Customer.countDocuments()).toBe(0);
  });

  it("rolls back both writes on rejection and denies a different agent", async () => {
    const before = await ReferralMember.findById(id).lean();
    const result = await referralTransaction(auth.id, [id], async session => {
      await ReferralMember.updateOne({ _id: id }, { $set: { name: "Do not commit" } }, { session });
      return new Response(null, { status: 409 });
    });
    expect(result.status).toBe(409);
    expect(await ReferralMember.findById(id).lean()).toEqual(before);
    const wrong = await referralTransaction("b".repeat(24), [id], async () => new Response(null));
    expect(wrong.status).toBe(404);
  });
});

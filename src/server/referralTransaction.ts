import mongoose, { type ClientSession } from "mongoose";
import { NextResponse } from "next/server";
import ReferralMember from "@/models/ReferralMember";
import Customer from "@/models/Customer";
import ReferralPayment from "@/models/ReferralPayment";
import { summarizeReferralLedger } from "@/lib/referralMath";

// Every change to a referral balance writes the same member first. Concurrent
// transactions conflict here, so MongoDB retries against a fresh snapshot.
class Rollback extends Error {
  constructor(readonly response: Response) { super("Ledger write rejected"); }
}

export async function referralTransaction(
  agentId: string, ids: unknown[], run: (session: ClientSession) => Promise<Response>,
) {
  const members = [...new Set(ids.filter(Boolean).map(id => String(id).toLowerCase()))].sort();
  try {
    return await mongoose.connection.transaction(async session => {
      for (const _id of members) {
        const lock = await ReferralMember.updateOne({ _id, agentId }, { $inc: { ledgerRevision: 1 } }, { session });
        if (lock.matchedCount !== 1)
          throw new Rollback(NextResponse.json({ error: "Referral not found" }, { status: 404 }));
      }
      const response = await run(session);
      if (!response.ok) throw new Rollback(response);
      return response;
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary" });
  } catch (error) {
    if (error instanceof Rollback) return error.response;
    if ((error as { code?: number }).code === 11000) throw error;
    return NextResponse.json({ error: "Ledger unavailable. Check history before retrying." }, { status: 503 });
  }
}

// MongoDB sessions require sequential operations inside the transaction.
export async function referralBalance(agentId: string, id: string, session: ClientSession) {
  const policies = await Customer.find({ agentId, referredById: id }, null, { session }).lean();
  const payments = await ReferralPayment.find({ agentId, referralId: id, voidedAt: null }, null, { session }).lean();
  return summarizeReferralLedger(policies, payments).balance;
}

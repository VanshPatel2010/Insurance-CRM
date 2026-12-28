import { referralTransaction } from "@/server/referralTransaction";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import ReferralMember from "@/models/ReferralMember";
import ReferralPayment from "@/models/ReferralPayment";
import {
  commissionAmount,
  commissionBaseAmount,
  summarizeReferralLedger,
  computePolicyStatuses,
} from "@/lib/referralMath";

type Params = { params: Promise<{ id: string }> };

// ── GET /api/referrals/:id ──────────────────────────────────────────────────────
export async function GET(_req: Request, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid referral ID" }, { status: 400 });
  }

  const agentId = session.user.id;
  await connectDB();

  const referral = await ReferralMember.findOne({ _id: id, agentId }).lean();
  if (!referral) {
    return NextResponse.json({ error: "Referral member not found" }, { status: 404 });
  }

  const [rawPolicies, payments] = await Promise.all([
    Customer.find({ agentId, referredById: id })
      .select("customerName policyNumber type premiumAmount premiumWithoutGst startDate referralAgentCode commissionType commissionValue premiumPaidByAgency policyType ownDamagePremium thirdPartyPremium details.policyType details.ownDamagePremium details.thirdPartyPremium")
      .sort({ startDate: -1 }).lean(),
    ReferralPayment.find({ agentId, referralId: id }).sort({ date: -1 }).lean(),
  ]);

  const paymentsOnly = new URL(_req.url).searchParams.get("view") === "payments";
  const policies = paymentsOnly ? [] : rawPolicies.map((policy: Record<string, unknown>) => ({
    ...policy,
    commissionAmount: commissionAmount(policy),
    commissionBase: commissionBaseAmount(policy),
  }));

  const paymentInputs = payments.map((p: Record<string, unknown>) => ({
    direction: p.direction as "sent" | "received",
    amount: p.amount as number,
    voidedAt: p.voidedAt as Date | null,
  }));

  const summary = summarizeReferralLedger(rawPolicies, paymentInputs);

  const policyStatuses = paymentsOnly ? [] : computePolicyStatuses(
    rawPolicies.map((p: Record<string, unknown>) => ({
      ...p,
      _id: String(p._id),
      startDate: String(p.startDate ?? ""),
    })),
    paymentInputs,
  );

  const member = paymentsOnly ? { _id: referral._id, name: referral.name, phone: referral.phone, email: referral.email } : referral;
  return NextResponse.json({ referral: member, policies, payments, summary, policyStatuses });
}

// ── DELETE /api/referrals/:id ───────────────────────────────────────────────────
export async function DELETE(_req: Request, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid referral ID" }, { status: 400 });
  }

  const agentId = session.user.id;
  await connectDB();

  return referralTransaction(agentId, [id], async tx => {
    const hasPolicies = await Customer.exists({ agentId, referredById: id }).session(tx);
    const hasPayments = await ReferralPayment.exists({ agentId, referralId: id }).session(tx);
    if (hasPolicies || hasPayments) return NextResponse.json(
      { error: "Cannot delete referral with existing policies or payments" }, { status: 409 },
    );
    await ReferralMember.deleteOne({ _id: id, agentId }, { session: tx });
    return NextResponse.json({ message: "Referral deleted" });
  });
}

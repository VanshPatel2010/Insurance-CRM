import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import { referralTransaction, referralBalance } from "@/server/referralTransaction";
import ReferralPayment from "@/models/ReferralPayment";

type Params = { params: Promise<{ id: string; paymentId: string }> };

// ── POST — Void a payment ──────────────────────────────────────────────────────

export async function POST(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, paymentId } = await params;
  if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(paymentId)) {
    return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
  }

  const agentId = session.user.id;
  const body = await req.json().catch(() => null);

  const reason = body?.reason;
  if (!reason || typeof reason !== "string" || !reason.trim()) {
    return NextResponse.json({ error: "reason is required" }, { status: 400 });
  }

  await connectDB();

  return referralTransaction(agentId, [id], async tx => {
    const payment = await ReferralPayment.findOne({
      _id: paymentId,
      referralId: id,
      agentId,
    }).session(tx);
    if (!payment) {
      return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    }

    if (payment.voidedAt) {
      return NextResponse.json(
        { error: "Payment is already voided" },
        { status: 409 },
      );
    }

    payment.voidedAt = new Date();
    payment.voidReason = reason.trim().slice(0, 500);
    payment.updatedAt = new Date();
    await payment.save({ session: tx });

    const currentBalance = await referralBalance(agentId, id, tx);
    return NextResponse.json({ payment: payment.toObject(), currentBalance });
  });
}

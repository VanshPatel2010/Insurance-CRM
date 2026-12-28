import { paymentDate, validDate } from "@/lib/businessDates";
import { validRequestId } from "@/lib/customerPayments";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import mongoose from "mongoose";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import { referralTransaction, referralBalance } from "@/server/referralTransaction";
import ReferralPayment from "@/models/ReferralPayment";
import { round2 } from "@/lib/referralMath";

type Params = { params: Promise<{ id: string }> };

const VALID_DIRECTIONS = ["sent", "received"] as const;
const VALID_MODES = ["cash", "upi", "bank", "cheque", "adjustment", "legacy"] as const;

// ── GET — List payments for a referral ─────────────────────────────────────────

export async function GET(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid referral ID" }, { status: 400 });
  }

  const agentId = session.user.id;
  const { searchParams } = req.nextUrl;

  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10) || 20));
  const skip = (page - 1) * limit;

  // Build date filter
  const dateFilter: Record<string, Date> = {};
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  if ((fromParam && !validDate(fromParam)) || (toParam && !validDate(toParam)) ||
      (fromParam && toParam && fromParam > toParam)) {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }
  if (fromParam) dateFilter.$gte = new Date(fromParam + "T00:00:00+05:30");
  if (toParam) dateFilter.$lte = new Date(toParam + "T23:59:59.999+05:30");

  const filter: Record<string, unknown> = { agentId, referralId: id };
  if (Object.keys(dateFilter).length > 0) {
    filter.date = dateFilter;
  }

  await connectDB();

  const [payments, total] = await Promise.all([
    ReferralPayment.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    ReferralPayment.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(total / limit) || 1;

  return NextResponse.json({ payments, total, page, totalPages });
}

// ── POST — Record a new payment ────────────────────────────────────────────────

export async function POST(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid referral ID" }, { status: 400 });
  }

  const agentId = session.user.id;
  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // ── Validate direction ────────────────────────────────────────────────────
  const direction = body.direction as string;
  if (!VALID_DIRECTIONS.includes(direction as typeof VALID_DIRECTIONS[number])) {
    return NextResponse.json(
      { error: "direction must be 'sent' or 'received'" },
      { status: 400 },
    );
  }

  // ── Validate amount ──────────────────────────────────────────────────────
  if ((typeof body.amount !== "number" && typeof body.amount !== "string") ||
      !/^\d+(\.\d{1,2})?$/.test(String(body.amount))) {
    return NextResponse.json({ error: "Use a positive amount with up to two decimal places." }, { status: 400 });
  }
  const rawAmount = Number(body.amount);
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return NextResponse.json({ error: "amount must be a positive finite number" }, { status: 400 });
  }
  if (rawAmount > 99_99_999) {
    return NextResponse.json({ error: "amount exceeds maximum allowed (₹99,99,999)" }, { status: 400 });
  }
  const amount = round2(rawAmount);

  // ── Validate mode ────────────────────────────────────────────────────────
  const mode = body.mode as string;
  if (!VALID_MODES.includes(mode as typeof VALID_MODES[number])) {
    return NextResponse.json(
      { error: `mode must be one of: ${VALID_MODES.join(", ")}` },
      { status: 400 },
    );
  }

  if ((body.note != null && typeof body.note !== "string") ||
      (body.reference != null && typeof body.reference !== "string")) {
    return NextResponse.json({ error: "Invalid payment details" }, { status: 400 });
  }
  // If mode is adjustment, note is required
  if (mode === "adjustment" && !body.note?.trim()) {
    return NextResponse.json(
      { error: "note is required for adjustment payments" },
      { status: 400 },
    );
  }

  // ── Validate date ────────────────────────────────────────────────────────
  const parsedDate = paymentDate(body.date);
  if (!parsedDate) return NextResponse.json({ error: "Enter a valid date up to tomorrow." }, { status: 400 });
  const clientRequestId = body.clientRequestId;
  if (clientRequestId !== undefined && !validRequestId(clientRequestId))
    return NextResponse.json({ error: "Invalid request ID" }, { status: 400 });
  const reference = body.reference ? String(body.reference).trim().slice(0, 200) : "";
  const note = body.note ? String(body.note).trim().slice(0, 500) : "";

  await connectDB();

  async function replay(tx?: mongoose.ClientSession) {
    const query = ReferralPayment.findOne({ agentId, clientRequestId });
    if (tx) query.session(tx);
    const existing = await query.lean();
    if (!existing) return null;
    if (existing.voidedAt || String(existing.referralId) !== id.toLowerCase() ||
        existing.direction !== direction || existing.amount !== amount || existing.mode !== mode ||
        existing.date.getTime() !== parsedDate!.getTime() || (existing.reference ?? "") !== reference ||
        (existing.note ?? "") !== note) {
      return NextResponse.json({ error: "Request ID already used. Review payment history." }, { status: 409 });
    }
    return NextResponse.json({ payment: existing });
  }
  if (clientRequestId) {
    const response = await replay();
    if (response) return response;
  }

  try {
    return await referralTransaction(agentId, [id], async tx => {
      if (clientRequestId) {
        const response = await replay(tx);
        if (response) return response;
      }
      const currentBalance = await referralBalance(agentId, id, tx);
      if (body.expectedBalance != null) {
        const expected = Number(body.expectedBalance);
        if (!Number.isFinite(expected) || Math.abs(expected - currentBalance) > 0.005)
          return NextResponse.json({ code: "BALANCE_CHANGED", currentBalance }, { status: 409 });
      }
      const newBalance = round2(currentBalance + (direction === "sent" ? -amount : amount));
      const overpaid = (currentBalance > 0.005 && newBalance < -0.005) ||
        (currentBalance < -0.005 && newBalance > 0.005);
      const [payment] = await ReferralPayment.create([{
        agentId, referralId: id, direction, amount, date: parsedDate, mode, reference, note, clientRequestId,
      }], { session: tx });
      return NextResponse.json({
        payment: payment.toObject(), currentBalance: newBalance,
        ...(overpaid ? { warning: "OVERPAYMENT" } : {}),
      }, { status: 201 });
    });
  } catch (error) {
    // The aborted session cannot be reused for a duplicate-key lookup.
    if (clientRequestId && (error as { code?: number }).code === 11000) {
      const response = await replay();
      if (response) return response;
    }
    return NextResponse.json({ error: "Payment not confirmed. Check history." }, { status: 503 });
  }
}

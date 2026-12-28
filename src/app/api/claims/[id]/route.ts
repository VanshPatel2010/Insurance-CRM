import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Claim from "@/models/Claim";

type Params = { params: Promise<{ id: string }> };

// ── GET /api/claims/[id] ───────────────────────────────────────────────────────
export async function GET(_req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();

  const claim = await Claim.findOne({ _id: id, agentId: session.user.id })
    .populate({ path: "customerId", select: "customerName policyNumber type", match: { agentId: session.user.id } })
    .lean();

  if (!claim) {
    return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  }

  return NextResponse.json(claim);
}

// ── PUT /api/claims/[id] ───────────────────────────────────────────────────────
export async function PUT(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch (err) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = z.object({
    status: z.enum(["Filed", "Under Review", "Approved", "Settled", "Rejected"]).optional(),
    settledAmount: z.string().trim().regex(/^(?:\d+(?:\.\d{1,2})?)?$/).optional(),
    newNote: z.string().trim().min(1).max(4000).optional(),
    description: z.string().trim().max(4000).optional(),
    claimDate: z.iso.date().optional(),
    claimNumber: z.string().trim().min(1).max(200).optional(),
    claimAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).optional(),
  }).strict().safeParse(body);
  if (!parsed.success || !Object.keys(parsed.data).length)
    return NextResponse.json({ error: "Invalid claim update" }, { status: 400 });
  const { newNote, ...updateFields } = parsed.data;

  const { id } = await params;
  await connectDB();
  
  const updatedClaim = await Claim.findOneAndUpdate(
    { _id: id, agentId: session.user.id },
    { $set: { ...updateFields, updatedAt: new Date() },
      ...(newNote ? { $push: { notes: { text: newNote } } } : {}) },
    { returnDocument: "after", runValidators: true },
  ).populate({ path: "customerId", select: "customerName policyNumber type", match: { agentId: session.user.id } }).lean();
  if (!updatedClaim) return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  return NextResponse.json(updatedClaim);
}

// ── DELETE /api/claims/[id] ────────────────────────────────────────────────────
export async function DELETE(_req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();

  const result = await Claim.deleteOne({ _id: id, agentId: session.user.id });
  
  if (result.deletedCount === 0) {
    return NextResponse.json({ error: "Claim not found or not authorized" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}

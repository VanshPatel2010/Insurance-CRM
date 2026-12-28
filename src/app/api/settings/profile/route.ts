import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Agent from "@/models/Agent";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();
  const agent = await Agent.findById(session.user.id);
  if (!agent) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  return NextResponse.json({
    name: agent.name,
    email: agent.email,
    phone: agent.phone,
    agencyName: agent.agencyName,
    licenseNumber: agent.licenseNumber,
    subscriptionTier: agent.subscriptionTier,
    subscriptionStatus: agent.subscriptionStatus,
    createdAt: agent.createdAt
  });
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = z.object({
    name: z.string().trim().min(1).max(200).optional(),
    phone: z.string().trim().min(1).max(25).optional(),
    agencyName: z.string().trim().min(1).max(200).optional(),
    licenseNumber: z.string().trim().max(100).nullable().optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!parsed.success || !Object.keys(parsed.data).length)
    return NextResponse.json({ error: "Invalid profile" }, { status: 400 });

  await connectDB();
  const agent = await Agent.findByIdAndUpdate(
    session.user.id,
    { $set: parsed.data },
    { returnDocument: "after", runValidators: true }
  );

  if (!agent) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}

import { validPassword, authAllowed } from "@/server/authSecurity";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Agent from "@/models/Agent";
import bcrypt from "bcryptjs";

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { currentPassword, newPassword } = await req.json();

  if (typeof currentPassword !== "string" || !currentPassword || !validPassword(newPassword)) {
    return NextResponse.json({ error: "Use at least 8 characters and at most 72 bytes" }, { status: 400 });
  }

  if (!await authAllowed("change", req.headers, session.user.id))
    return NextResponse.json({ error: "Please try again later." }, { status: 429 });
  await connectDB();
  const agent = await Agent.findById(session.user.id).select("+password");
  
  if (!agent) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  const isMatch = await bcrypt.compare(currentPassword, agent.password);
  if (!isMatch) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
  }

  const saved = await Agent.updateOne({ _id: session.user.id, password: agent.password }, {
    $set: { password: await bcrypt.hash(newPassword, 12) },
    $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 },
    $inc: { sessionVersion: 1 },
  });
  if (!saved.matchedCount) return NextResponse.json({ error: "Please sign in again." }, { status: 409 });

  return NextResponse.json({ success: true });
}

import { authAllowed, tokenDigest } from "@/server/authSecurity";
import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import Agent from '@/models/Agent';
import { sendPasswordResetEmail, sendVerificationEmail } from '@/lib/email';
import crypto from 'crypto';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    // ── 1. Validate email FIRST (before rate limiter so the key is never 'unknown') ──
    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json({ error: 'Please provide a valid email address.' }, { status: 400 });
    }

    if (!await authAllowed("forgot", request.headers, email))
      return NextResponse.json({ error: "Please try again later." }, { status: 429 });

    await connectDB();
    const agent = await Agent.findOne({ email });
    if (agent) {
      const token = crypto.randomBytes(32).toString("hex");
      const digest = tokenDigest(token);
      if (agent.isVerified) {
        await Agent.updateOne({ _id: agent._id }, { $set: {
          resetPasswordToken: digest, resetPasswordExpires: new Date(Date.now() + 3600000),
        } });
        await sendPasswordResetEmail(agent.email, token, request);
      } else {
        const updated = await Agent.updateOne({ _id: agent._id, isVerified: false }, { $set: {
          verificationToken: digest, verificationTokenExpires: new Date(Date.now() + 86400000),
        } });
        if (updated.matchedCount) await sendVerificationEmail(agent.email, token, request);
      }
    }

    // Always return the same message to prevent email enumeration
    return NextResponse.json({
      message: 'If an account exists, check your inbox for a password reset or verification link.',
    });
  } catch (error) {
    console.error('Forgot password error');
    return NextResponse.json(
      { error: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}

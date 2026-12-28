import { authAllowed, tokenDigest, validPassword } from "@/server/authSecurity";
import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import Agent from '@/models/Agent';
import bcrypt from 'bcryptjs';

export async function POST(request: Request) {
  try {
    const { token, password } = await request.json();

    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !password) {
      return NextResponse.json({ error: 'Token and password are required' }, { status: 400 });
    }

    if (!validPassword(password)) {
      return NextResponse.json({ error: 'Password must be at least 8 characters and at most 72 bytes' }, { status: 400 });
    }

    if (!await authAllowed("reset", request.headers))
      return NextResponse.json({ error: "Please try again later." }, { status: 429 });
    await connectDB();

    const agent = await Agent.findOneAndUpdate({
      resetPasswordToken: tokenDigest(token),
      resetPasswordExpires: { $gt: Date.now() },
    }, {
      $set: { password: await bcrypt.hash(password, 12) },
      $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 },
      $inc: { sessionVersion: 1 },
    });

    if (!agent) {
      return NextResponse.json(
        { error: 'Password reset token is invalid or has expired.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ message: 'Password has been reset successfully' });
  } catch (error) {
    console.error('Reset password error');
    return NextResponse.json(
      { error: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}

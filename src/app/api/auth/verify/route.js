import { tokenDigest } from "@/server/authSecurity";
import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import Agent from '@/models/Agent';
import { getAppBaseUrl } from '@/lib/email';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token || !/^[0-9a-f]{64}$/.test(token)) {
      return NextResponse.json(
        { success: false, message: 'Verification token is required.' },
        { status: 400 }
      );
    }

    await connectDB();

    // Find agent with valid token that has not expired
    const agent = await Agent.findOneAndUpdate({
      verificationToken: tokenDigest(token),
      verificationTokenExpires: { $gt: Date.now() },
    }, { $set: { isVerified: true }, $unset: { verificationToken: 1, verificationTokenExpires: 1 } });

    if (!agent) {
      return NextResponse.json(
        { success: false, message: 'Invalid or expired verification token.' },
        { status: 400 }
      );
    }

    // Redirect to login page with a success message
    const baseUrl = getAppBaseUrl(request);
    return NextResponse.redirect(`${baseUrl}/login?verified=true`);
  } catch (error) {
    console.error('[Verify Email Error]');
    return NextResponse.json(
      { success: false, message: 'Internal server error.' },
      { status: 500 }
    );
  }
}

import { InvalidDocument, readDocument } from "@/lib/extractionInput";
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/authOptions';
import { extractionRateLimit } from "@/lib/rateLimit";

import { extractPolicyData } from '@/lib/aiExtraction';

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (process.env.NODE_ENV === "production" && (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN))
      return NextResponse.json({ error: "Extraction unavailable. Enter details manually." }, { status: 503 });
    if (process.env.UPSTASH_REDIS_REST_URL) {
      const { success, limit, reset, remaining, reason } = await extractionRateLimit.limit(
        session.user.id
      );
      if (reason === "timeout")
        return NextResponse.json({ fallbackToManual: true, error: "Extraction unavailable. Enter details manually." }, { status: 503 });
      if (!success) {
        return NextResponse.json(
          { error: 'Too many PDF extractions. Please wait a minute before trying again.' },
          { status: 429, headers: {
            'X-RateLimit-Limit': limit.toString(),
            'X-RateLimit-Remaining': remaining.toString(),
            'X-RateLimit-Reset': reset.toString()
          }}
        );
      }
    }

    const result = await extractPolicyData(await readDocument(req));
    if (!result.success) {
      return NextResponse.json(result, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({
      success: true, data: result.data, provider: result.provider, fileName: "pre-extracted-data",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof InvalidDocument ? error.status : 503;
    return NextResponse.json({
      fallbackToManual: true,
      error: status === 413 ? "Document too large. Enter details manually." :
        "Unable to extract this document. Try another PDF or enter details manually.",
    }, { status });
  }
}

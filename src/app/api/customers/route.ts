import { maxExportRows, maxServerPdfBytes } from "@/lib/reportLimits";
import { reportRateLimit } from "@/lib/rateLimit";
import { referralTransaction } from "@/server/referralTransaction";
import { exportRange, policyHeader, policyRow } from "@/lib/policyCsv";
import { renewalWindow } from "@/lib/businessDates";
import { emptyAccount, postPayment } from "@/lib/customerPayments";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import Company from "@/models/Company";
import FamilyGroup from "@/models/FamilyGroup";
import ReferralMember from "@/models/ReferralMember";
import { customerSchema, escapeRegExp } from "@/lib/validations";

// ── GET /api/customers ─────────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const search = searchParams.get("search") || "";
  const type = searchParams.get("type") || "";
  const status = searchParams.get("status") || "";
  const parsedPage = Number.parseInt(searchParams.get("page") ?? "1", 10) || 1;
  const parsedLimit = Number.parseInt(searchParams.get("limit") ?? "50", 10) || 50;
  
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const MAX_LIMIT = 100;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
    ? Math.min(parsedLimit, MAX_LIMIT)
    : 50;

  await connectDB();

  // Build filter scoped to this agent
  const filter: Record<string, unknown> = { agentId: session.user.id };

  if (type && type !== "all") {
    filter.type = type;
  }

  if (search) {
    const safeSearch = escapeRegExp(search);
    filter.$or = [
      { customerName: { $regex: safeSearch, $options: "i" } },
      { phone: { $regex: safeSearch, $options: "i" } },
      { additionalPhones: { $regex: safeSearch, $options: "i" } },
      { policyNumber: { $regex: safeSearch, $options: "i" } },
    ];
  }

  const { today, soon: in30 } = renewalWindow();

  if (status === "Active") {
    // endDate as string comparison: greater than today in YYYY-MM-DD form
    filter.endDate = { $gt: today };
    // Exclude expiring-soon from "Active" filter
    filter.$and = [{ endDate: { $gt: in30 } }];
  } else if (status === "Expired") {
    filter.endDate = { $lt: today };
  } else if (status === "Expiring Soon") {
    filter.endDate = {
      $gte: today,
      $lte: in30,
    };
  }

  const payments = searchParams.get("payments");
  const outstanding = payments === "pending" || payments === "due";
  if (payments === "all") filter["customerAccount.revision"] = { $gt: 0 };
  if (outstanding) filter["customerAccount.balance"] = { $gt: 0 };
  if (payments === "due") filter["customerAccount.due"] = { $lte: today };
  if (payments === "settled") filter["customerAccount.balance"] = 0;
  const newest = { createdAt: -1, _id: -1 } as const;
  const format = searchParams.get("format");
  if (format === "csv" || format === "pdf") {
    const from = searchParams.get("from") ?? "";
    const to = searchParams.get("to") ?? "";
    const field = searchParams.get("dateField") ?? "";
    const range = exportRange(field, from, to);
    if (!range) return NextResponse.json({ error: "Choose a valid date range." }, { status: 400 });
    if (process.env.NODE_ENV === "production" || process.env.UPSTASH_REDIS_REST_URL) {
      const check = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
        ? await reportRateLimit.limit(session.user.id).catch(() => null) : null;
      if (!check || check.reason === "timeout")
        return NextResponse.json({ error: "Downloads temporarily unavailable." }, { status: 503 });
      if (!check.success)
        return NextResponse.json({ error: "Please wait a minute before downloading again." }, { status: 429 });
    }
    const maxRows = maxExportRows[format];
    const tooLarge = () => NextResponse.json({
      error: "Report too large. Narrow the date range or filters and retry.",
    }, { status: 413 });
    const criteria = { $and: [filter, range] };
    if (await Customer.countDocuments(criteria, { limit: maxRows + 1 }) > maxRows) return tooLarge();
    const cursor = Customer.find(criteria)
      .select("createdAt policyNumber customerName phone details.registrationNumber details.vehicleReg type companyId startDate endDate premiumAmount")
      .populate({ path: "companyId", select: "name", match: { agentId: session.user.id } })
      .sort(newest).lean().cursor({ batchSize: 200 });
    let rows = 0;
    const headers = {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="policies-${field}-${from}-${to}.${format}"`,
    };
    if (format === "pdf") {
      try {
        const first = await cursor.next();
        if (!first) return new Response(null, { status: 204, headers });
        const { policyPdf } = await import("@/server/policyPdf");
        const report = policyPdf(field, from, to);
        let item = first;
        while (item) {
          if (++rows > maxRows || req.signal.aborted) return tooLarge();
          report.add(item);
          item = await cursor.next();
        }
        const bytes = report.finish();
        if (bytes.length > maxServerPdfBytes) return tooLarge();
        return new Response(new Uint8Array(bytes), {
          headers: { ...headers, "Content-Type": "application/pdf" },
        });
      } finally {
        await cursor.close();
      }
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(encoder.encode(policyHeader)); },
      async pull(controller) {
        try {
          const item = await cursor.next();
          if (item && ++rows > maxRows) throw new Error("Report changed during export");
          if (item) controller.enqueue(encoder.encode(policyRow(item)));
          else { await cursor.close(); controller.close(); }
        } catch {
          controller.error(new Error("Download interrupted"));
          await cursor.close();
        }
      },
      async cancel() { await cursor.close(); },
    });
    return new Response(stream, { headers: {
      ...headers, "Content-Type": "text/csv; charset=utf-8",
    } });
  }
  const skip = (page - 1) * limit;

  const CUSTOMER_LIST_FIELDS =
    "_id customerName phone customerAccount.balance customerAccount.due type policyNumber companyId premiumAmount endDate familyGroupId familyMemberName familyRelationship createdAt";

  const [total, customers] = await Promise.all([
    Customer.countDocuments(filter),
    Customer.find(filter)
      .select(CUSTOMER_LIST_FIELDS)
      .sort(outstanding && searchParams.get("order") === "due" ? { "customerAccount.due": 1, _id: 1 } : newest)
      .skip(skip)
      .limit(limit)
      .populate({ path: "familyGroupId", select: "familyName primaryPolicyholderName primaryPhone", match: { agentId: session.user.id } })
      .lean(),
  ]);

  return NextResponse.json({
    customers,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  });
}

// ── POST /api/customers ────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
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

  const parsed = customerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.format() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  let customerAccount: ReturnType<typeof postPayment> | undefined;
  if (data.initialAdvance !== undefined) {
    if (!Customer.schema.path("customerAccount.balance")) {
      return NextResponse.json({ error: "Payment storage is unavailable. Restart the server and retry." }, { status: 503 });
    }
    try {
      customerAccount = postPayment(emptyAccount, { ...data.initialAdvance, kind: "advance" });
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 400 });
    }
  }

  await connectDB();

  // Check duplicate policyNumber for this agent
  const existing = await Customer.findOne({
    agentId: session.user.id,
    policyNumber: data.policyNumber,
  });
  if (existing) {
    return NextResponse.json(
      {
        error: `Policy number "${data.policyNumber}" already exists for your account.`,
      },
      { status: 409 }
    );
  }

  // Extract type-specific fields into details
  const {
    type,
    customerName,
    phone,
    additionalPhones,
    email,
    address,
    policyNumber,
    companyId,
    premiumAmount,
    premiumWithoutGst,
    sumInsured,
    startDate,
    endDate,
    familyGroupId,
    familyMemberName,
    familyRelationship,
    referredById,
    referralAgentCode,
    commissionType,
    commissionValue,
    commissionStatus,
    premiumPaidByAgency,
    // paymentReceivedFromReferral and paymentSentToReferral are deprecated —
    // payments are now tracked in the ReferralPayment ledger model
    paymentReceivedFromReferral: _legacyReceived,
    paymentSentToReferral: _legacySent,
    initialAdvance: _initial, customerAccount: _account,
    details: submittedDetails,
    ...rest
  } = data as any;

  if ([familyGroupId, companyId, referredById].some(value => value != null && value !== "" &&
    (typeof value !== "string" || !/^[a-f0-9]{24}$/i.test(value)))) {
    return NextResponse.json({ error: "Invalid linked record" }, { status: 400 });
  }
  if (familyGroupId) {
    const family = await FamilyGroup.findOne({
      _id: familyGroupId,
      agentId: session.user.id,
    });
    if (!family) {
      return NextResponse.json({ error: "Family group not found" }, { status: 404 });
    }
  }

  if (!companyId) {
    return NextResponse.json({ error: "Company is required" }, { status: 400 });
  }

  const company = await Company.findOne({
    _id: companyId,
    agentId: session.user.id,
  });
  if (!company) {
    return NextResponse.json({ error: "Company not found" }, { status: 404 });
  }

  if (referredById) {
    const referral = await ReferralMember.findOne({
      _id: referredById,
      agentId: session.user.id,
    });
    if (!referral) {
      return NextResponse.json({ error: "Referral member not found" }, { status: 404 });
    }
  }

  const cleanedAdditionalPhones = Array.isArray(additionalPhones)
    ? Array.from(
        new Set(
          additionalPhones
            .map((num: unknown) => String(num ?? "").trim())
            .filter((num: string) => num && num !== phone)
        )
      ).slice(0, 10)
    : [];

  try {
    const record = {
      customerAccount,
      agentId: session.user.id,
      type,
      customerName,
      phone,
      additionalPhones: cleanedAdditionalPhones,
      email: email ?? "",
      address: address ?? "",
      policyNumber,
      companyId,
      premiumAmount,
      premiumWithoutGst: premiumWithoutGst ?? "",
      sumInsured: sumInsured ?? "",
      startDate,
      endDate,
      familyGroupId: familyGroupId || null,
      familyMemberName: familyMemberName ?? customerName,
      familyRelationship: familyRelationship ?? "",
      referredById: referredById || null,
      referralAgentCode: referredById ? referralAgentCode ?? "" : "",
      commissionType: referredById ? commissionType || "percentage" : "",
      commissionValue: referredById ? commissionValue ?? "" : "",
      commissionStatus: referredById ? commissionStatus || "Pending" : "Pending",
      premiumPaidByAgency: referredById ? premiumPaidByAgency ?? "" : "",
      // Deprecated: payments are now tracked in the ReferralPayment ledger
      paymentReceivedFromReferral: "",
      paymentSentToReferral: "",
      details: { ...(submittedDetails ?? {}), ...rest },
    };
    if (referredById) {
      return await referralTransaction(session.user.id, [referredById], async tx => {
        const [created] = await Customer.create([record], { session: tx });
        if (customerAccount && created.customerAccount?.balance !== customerAccount.balance)
          return NextResponse.json({ error: "Payment not confirmed. Policy creation cancelled." }, { status: 500 });
        return NextResponse.json(created, { status: 201 });
      });
    }
    const customer = await Customer.create(record);

    if (customerAccount && customer.customerAccount?.balance !== customerAccount.balance) {
      return NextResponse.json({
        error: "Policy created, but payment could not be confirmed. Open the policy and check payment history before recording it again.",
      }, { status: 500 });
    }
    return NextResponse.json(customer, { status: 201 });
  } catch (error: any) {
    if (
      error?.code === 11000 &&
      error?.keyPattern?.agentId &&
      error?.keyPattern?.policyNumber
    ) {
      return NextResponse.json(
        { error: `Policy number "${policyNumber}" already exists for your account.` },
        { status: 409 }
      );
    }

    return NextResponse.json({ error: "Failed to create customer" }, { status: 500 });
  }
}

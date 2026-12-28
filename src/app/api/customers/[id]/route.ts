import { referralTransaction } from "@/server/referralTransaction";
import { reconcileAccount } from "@/lib/customerPayments";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import Company from "@/models/Company";
import FamilyGroup from "@/models/FamilyGroup";
import ReferralMember from "@/models/ReferralMember";
import { customerUpdateSchema } from "@/lib/validations";

type Params = { params: Promise<{ id: string }> };

// ── GET /api/customers/[id] ────────────────────────────────────────────────────
export async function GET(_req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();

  const customer = await Customer.findOne({
    _id: id,
    agentId: session.user.id,
  })
    .populate({ path: "companyId", select: "name", match: { agentId: session.user.id } })
    .populate({ path: "familyGroupId", select: "familyName primaryPolicyholderName primaryPhone", match: { agentId: session.user.id } })
    .populate({ path: "referredById", select: "name phone email", match: { agentId: session.user.id } })
    .lean();

  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  return NextResponse.json(customer);
}

// ── PUT /api/customers/[id] ────────────────────────────────────────────────────
export async function PUT(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();

  const customer = await Customer.findOne({
    _id: id,
    agentId: session.user.id,
  });

  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  let body;
  try {
    body = await req.json();
  } catch (err) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Validate the incoming updates against Zod
  const parsed = customerUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.format() },
      { status: 400 }
    );
  }

  const data = parsed.data;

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

    _id: _i,
    agentId: _a,
    createdAt: _c,

    initialAdvance: _initial, customerAccount: _account,
    details: submittedDetails,
    ...rest
  } = data as any;

  // Check for duplicate policyNumber on update (allow same record)
  if (policyNumber && policyNumber !== customer.policyNumber) {
    const duplicate = await Customer.findOne({
      agentId: session.user.id,
      policyNumber,
      _id: { $ne: id },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `Policy number "${policyNumber}" already exists.` },
        { status: 409 }
      );
    }
  }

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

  if (companyId) {
    const company = await Company.findOne({
      _id: companyId,
      agentId: session.user.id,
    });
    if (!company) {
      return NextResponse.json({ error: "Company not found" }, { status: 404 });
    }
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

  const nextPhone = phone || customer.phone;
  const cleanedAdditionalPhones =
    additionalPhones !== undefined
      ? Array.isArray(additionalPhones)
        ? Array.from(
            new Set(
              additionalPhones
                .map((num: unknown) => String(num ?? "").trim())
                .filter((num: string) => num && num !== nextPhone)
            )
          ).slice(0, 10)
        : []
      : customer.additionalPhones ?? [];

  const previousReferral = customer.referredById ?? null;
  Object.assign(customer, {
    ...(type && { type }),
    ...(customerName && { customerName }),
    ...(phone && { phone }),
    additionalPhones: cleanedAdditionalPhones,
    email: email ?? customer.email,
    address: address ?? customer.address,
    ...(policyNumber && { policyNumber }),
    companyId: companyId || customer.companyId || null,
    ...(premiumAmount && { premiumAmount }),
    premiumWithoutGst: premiumWithoutGst ?? customer.premiumWithoutGst ?? "",
    sumInsured: sumInsured ?? customer.sumInsured ?? "",
    ...(startDate && { startDate }),
    ...(endDate && { endDate }),
    familyGroupId: familyGroupId || null,
    familyMemberName: familyMemberName ?? customer.familyMemberName ?? "",
    familyRelationship: familyRelationship ?? customer.familyRelationship ?? "",
    referredById: referredById || null,
    referralAgentCode: referredById ? referralAgentCode ?? customer.referralAgentCode ?? "" : "",
    commissionType: referredById ? commissionType || customer.commissionType || "percentage" : "",
    commissionValue: referredById ? commissionValue ?? customer.commissionValue ?? "" : "",
    commissionStatus: referredById ? commissionStatus || customer.commissionStatus || "Pending" : "Pending",
    premiumPaidByAgency: referredById ? premiumPaidByAgency ?? customer.premiumPaidByAgency ?? "" : "",
    // Deprecated: payments are now tracked in the ReferralPayment ledger
    // Keep existing values for legacy data, but don't accept new ones
    paymentReceivedFromReferral: customer.paymentReceivedFromReferral ?? "",
    paymentSentToReferral: customer.paymentSentToReferral ?? "",
    details: { ...customer.details, ...(submittedDetails ?? {}), ...rest },
    updatedAt: new Date(),
  });

  try {
    // Document save predicates are not cast. Use the scoped document's ObjectId.
    customer.$where = { agentId: customer.agentId, referredById: previousReferral };
    if (previousReferral || referredById) {
      return await referralTransaction(session.user.id, [previousReferral, referredById], async tx => {
        await customer.save({ session: tx });
        return NextResponse.json(customer);
      });
    }
    await customer.save();
    return NextResponse.json(customer);
  } catch (error: any) {
    if (
      error?.code === 11000 &&
      error?.keyPattern?.agentId &&
      error?.keyPattern?.policyNumber
    ) {
      return NextResponse.json(
        { error: `Policy number "${policyNumber}" already exists.` },
        { status: 409 }
      );
    }

    return NextResponse.json({ error: "Failed to update customer" }, { status: 500 });
  }
}

// ── DELETE /api/customers/[id] ─────────────────────────────────────────────────
export async function DELETE(_req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();

  const policy = await Customer.findOne({ _id: id, agentId: session.user.id }).select("customerAccount referredById").lean();
  if (!policy) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  const account = policy.customerAccount;
  if (account && (!reconcileAccount(account) || account.balance !== 0))
    return NextResponse.json({ error: "Reconcile and settle the customer balance before deletion." }, { status: 409 });

  const filter = {
    referredById: policy.referredById ?? null,
    "customerAccount.revision": account?.revision ?? { $exists: false },
    "customerAccount.balance": account ? 0 : { $exists: false },
    _id: id,
    agentId: session.user.id,
  };
  if (policy.referredById) {
    return referralTransaction(session.user.id, [policy.referredById], async tx => {
      const removed = await Customer.findOneAndDelete(filter, { session: tx });
      return removed ? NextResponse.json({ message: "Customer deleted successfully" }) :
        NextResponse.json({ error: "Policy changed. Review before deleting." }, { status: 409 });
    });
  }
  const deleted = await Customer.findOneAndDelete(filter);

  if (!deleted) {
    if (await Customer.exists({ _id: id, agentId: session.user.id }))
      return NextResponse.json({ error: "Settle the customer balance before deleting this policy." }, { status: 409 });
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  return NextResponse.json({ message: "Customer deleted successfully" });
}

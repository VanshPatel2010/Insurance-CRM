import { familyPhone } from "@/lib/familyPhone";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import FamilyGroup, { normalizeFamilyName } from "@/models/FamilyGroup";
import { escapeRegExp } from "@/lib/validations";

function toNumber(value: unknown) {
  const parsed = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();
  const groups = await FamilyGroup.find({ agentId: session.user.id })
    .sort({ familyName: 1 })
    .lean();
  const policies = await Customer.find({
    agentId: session.user.id,
    familyGroupId: { $ne: null },
  })
    .select("familyGroupId premiumAmount endDate")
    .lean();

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const today = now.toISOString().split("T")[0];
  const soon = in30.toISOString().split("T")[0];

  const summaries = new Map<string, { policyCount: number; totalPremium: number; renewalAlerts: number }>();
  for (const policy of policies) {
    const id = String(policy.familyGroupId);
    const current = summaries.get(id) ?? {
      policyCount: 0,
      totalPremium: 0,
      renewalAlerts: 0,
    };
    current.policyCount += 1;
    current.totalPremium += toNumber(policy.premiumAmount);
    if (policy.endDate >= today && policy.endDate <= soon) {
      current.renewalAlerts += 1;
    }
    summaries.set(id, current);
  }

  return NextResponse.json({
    familyGroups: groups.map((group) => ({
      ...group,
      ...(summaries.get(String(group._id)) ?? {
        policyCount: 0,
        totalPremium: 0,
        renewalAlerts: 0,
      }),
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const familyName = String(body?.familyName ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
  const primaryPolicyholderName = String(body?.primaryPolicyholderName ?? "").trim().slice(0, 200);
  if (!familyName || !primaryPolicyholderName) {
    return NextResponse.json(
      { error: "Family name and primary policyholder are required" },
      { status: 400 },
    );
  }

  const primaryPhone = familyPhone(body?.primaryPhone ?? "");
  if (primaryPhone === null) return NextResponse.json({ error: "Invalid family phone number." }, { status: 400 });
  const normalizedName = normalizeFamilyName(familyName);
  // Matches legacy docs that do not have normalizedName yet (case-insensitive, collapsed spaces)
  const legacyNameRegex = new RegExp(
    `^\\s*${familyName.split(" ").map(escapeRegExp).join("\\s+")}\\s*$`,
    "i",
  );

  await connectDB();

  const existing = await FamilyGroup.findOne({
    agentId: session.user.id,
    $or: [
      { normalizedName },
      { familyName: legacyNameRegex },
    ],
  })
    .select("familyName")
    .lean();

  if (existing) {
    return NextResponse.json(
      {
        error: `Family group "${existing.familyName}" already exists. Please select it from "Assign to existing family".`,
        code: "DUPLICATE_FAMILY_GROUP",
      },
      { status: 409 },
    );
  }

  try {
    const familyGroup = await FamilyGroup.create({
      agentId: session.user.id,
      familyName,
      normalizedName,
      primaryPolicyholderName,
      primaryPhone,
      notes: String(body?.notes ?? "").trim().slice(0, 1000),
    });

    return NextResponse.json(familyGroup, { status: 201 });
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: number }).code === 11000
    ) {
      return NextResponse.json(
        {
          error: `Family group "${familyName}" already exists. Please select it from "Assign to existing family".`,
          code: "DUPLICATE_FAMILY_GROUP",
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: "Failed to create family group" },
      { status: 500 },
    );
  }
}

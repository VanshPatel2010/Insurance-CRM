import { familyPhone } from "@/lib/familyPhone";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import FamilyGroup from "@/models/FamilyGroup";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  await connectDB();
  const familyGroup = await FamilyGroup.findOne({
    _id: id,
    agentId: session.user.id,
  }).lean();
  if (!familyGroup) {
    return NextResponse.json({ error: "Family group not found" }, { status: 404 });
  }

  const policies = await Customer.find({
    agentId: session.user.id,
    familyGroupId: id,
  })
    .select("customerName familyMemberName familyRelationship policyNumber type premiumAmount endDate")
    .sort({ endDate: 1 })
    .lean();

  return NextResponse.json({ familyGroup, policies });
}

export async function PATCH(req: Request, { params }: Params) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const input = await req.json().catch(() => null);
  const primaryPhone = familyPhone(input?.primaryPhone);
  if (!/^[a-f\d]{24}$/i.test(id) || primaryPhone === null)
    return NextResponse.json({ error: "Enter 6–15 digits with an optional country prefix." }, { status: 400 });
  await connectDB();
  const group = await FamilyGroup.findOneAndUpdate(
    { _id: id, agentId: session.user.id },
    { $set: { primaryPhone, updatedAt: new Date() } },
    { new: true, runValidators: true },
  ).lean();
  if (!group) return NextResponse.json({ error: "Family group not found." }, { status: 404 });
  return NextResponse.json(group);
}

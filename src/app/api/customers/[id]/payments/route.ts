import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import { emptyAccount, postPayment } from "@/lib/customerPayments";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const input = await req.json().catch(() => null);
  if (!/^[a-f\d]{24}$/i.test(id) || !Number.isSafeInteger(input?.revision))
    return NextResponse.json({ error: "Invalid policy or payment revision." }, { status: 400 });

  await connectDB();
  const scope = { agentId: session.user.id, _id: id };
  const policy = await Customer.findOne(scope).select("customerAccount").lean();
  if (!policy) return NextResponse.json({ error: "Policy not found." }, { status: 404 });
  const previous = policy.customerAccount ?? emptyAccount;
  const conflict = () => NextResponse.json({
    error: "The payment record changed. Reload and check the history before trying again.",
  }, { status: 409 });
  if (previous.revision !== input.revision) return conflict();
  let account;
  try {
    account = postPayment(previous, input);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  // The first write also supports policies created before payment tracking.
  const saved = await Customer.findOneAndUpdate({
    ...scope,
    "customerAccount.revision": previous.revision || { $exists: false },
  }, { $set: { customerAccount: account, updatedAt: new Date() } }, {
    runValidators: true, returnDocument: "after", projection: { customerAccount: 1 }, strict: "throw",
  }).lean();
  if (!saved) return conflict();
  const stored = saved.customerAccount;
  if (stored?.revision !== account.revision || stored.balance !== account.balance ||
      stored.due !== account.due || stored.entries?.length !== account.entries.length) {
    return NextResponse.json({ error: "Payment not confirmed. Reload the policy and check its history." }, { status: 500 });
  }
  return NextResponse.json(stored, { status: 201 });
}

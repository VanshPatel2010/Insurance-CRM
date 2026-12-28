import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/authOptions";
import { connectDB } from "@/lib/mongodb";
import Customer from "@/models/Customer";
import { emptyAccount, postPayment, reconcileAccount, validRequestId, type Account } from "@/lib/customerPayments";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) return NextResponse.json({ error: "Invalid policy." }, { status: 400 });
  await connectDB();
  const policy = await Customer.findOne({ agentId: session.user.id, _id: id })
    .select("customerName policyNumber type customerAccount").lean();
  if (!policy) return NextResponse.json({ error: "Policy not found." }, { status: 404 });
  return NextResponse.json(policy, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const input = await req.json().catch(() => null);
  if (!/^[a-f\d]{24}$/i.test(id) || !Number.isSafeInteger(input?.revision) || input.revision < 0 ||
      (input.clientRequestId !== undefined && !validRequestId(input.clientRequestId)))
    return NextResponse.json({ error: "Invalid policy or payment revision." }, { status: 400 });

  await connectDB();
  const scope = { agentId: session.user.id, _id: id };
  const policy = await Customer.findOne(scope).select("customerAccount").lean();
  if (!policy) return NextResponse.json({ error: "Policy not found." }, { status: 404 });
  const previous: Account = policy.customerAccount ?? emptyAccount;
  const conflict = () => NextResponse.json({
    error: "The payment record changed. Reload and check the history before trying again.",
  }, { status: 409 });
  function retry(current: Account) {
    const entry = current.entries[input.revision];
    if (!input.clientRequestId || entry?.clientRequestId !== input.clientRequestId) return conflict();
    // Rebuild the original action even if later payments have changed the balance.
    const entries = current.entries.slice(0, input.revision);
    try {
      const expected = postPayment({
        entries, revision: entries.length, due: entries.at(-1)?.due ?? "",
        balance: entries.reduce((total, item) => total + item.paise, 0),
      }, input).entries[input.revision];
      for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
        if (key !== "recordedAt" && entry[key] !== expected[key]) return conflict();
      }
      return NextResponse.json(current);
    } catch {
      return conflict();
    }
  }
  if (!reconcileAccount(previous)) return NextResponse.json({
    error: "Payment history does not reconcile. Contact an administrator.",
  }, { status: 409 });
  if (previous.revision !== input.revision) return retry(previous);
  if (input.clientRequestId && previous.entries.some(e =>
    e.clientRequestId === input.clientRequestId)) return conflict();
  let account;
  try {
    account = postPayment(previous, input);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  // The first write also supports policies created before payment tracking.
  const saved = await Customer.findOneAndUpdate({
    ...scope,
    "customerAccount.revision": policy.customerAccount?.revision ?? { $exists: false },
  }, { $set: { customerAccount: account, updatedAt: new Date() } }, {
    runValidators: true, returnDocument: "after", projection: { customerAccount: 1 }, strict: "throw",
  }).lean();
  if (!saved) {
    if (!input.clientRequestId) return conflict();
    const latest = await Customer.findOne(scope).select("customerAccount").lean();
    const current = latest?.customerAccount;
    return current && reconcileAccount(current) ? retry(current) : conflict();
  }
  const stored = saved.customerAccount;
  if (stored?.revision !== account.revision || stored.balance !== account.balance ||
      stored.due !== account.due || !reconcileAccount(stored) || stored.entries.at(-1)?.clientRequestId !== input.clientRequestId) {
    return NextResponse.json({ error: "Payment not confirmed. Reload the policy and check its history." }, { status: 500 });
  }
  return NextResponse.json(stored, { status: 201 });
}

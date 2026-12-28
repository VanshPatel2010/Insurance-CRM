/**
 * Offline preflight only. Run with node --import tsx scripts/check-payment-ledgers.ts < snapshot.ndjson
 * One row per policy { agentId, policyId, customerAccount } or per referral
 * { agentId, referralId, policies, payments, expectedBalance } (rupees).
 * Supply pseudonymous IDs and projected fields only. expectedBalance must come
 * from an independent statement. Missing accounts may be explicitly null.
 * Output contains counts only. Failure exits nonzero. No database or writes.
 */
import { createInterface } from "node:readline";
import { reconcileAccount, validRequestId } from "../src/lib/customerPayments";
import { summarizeReferralLedger } from "../src/lib/referralMath";

const seen = new Set<string>();
const counts = { policies: 0, entries: 0, referrals: 0, payments: 0, rejectedRows: 0 };

function unique(...parts: string[]) {
  const key = JSON.stringify(parts);
  if (!parts.every(validRequestId) || seen.has(key)) throw new Error();
  seen.add(key);
}
function rupees(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(Math.round(value * 100)) &&
    Math.round(value * 100) / 100 === value;
}

function check(line: string) {
  const row = JSON.parse(line);
  const { agentId, policyId, customerAccount, referralId, policies, payments, expectedBalance } = row;
  if ("policyId" in row && !("referralId" in row)) {
    unique("policy", agentId, policyId);
    if (customerAccount !== null) {
      if (!reconcileAccount(customerAccount)) throw new Error();
      counts.entries += customerAccount.entries.length;
    }
    counts.policies++;
    return;
  }
  if ("policyId" in row || !Array.isArray(policies) || !Array.isArray(payments) ||
      !rupees(expectedBalance)) throw new Error();
  unique("referral", agentId, referralId);
  for (const payment of payments) {
    if (!["sent", "received"].includes(payment.direction) || !rupees(payment.amount) ||
        payment.amount <= 0) throw new Error();
    if (payment.clientRequestId !== undefined) unique("request", agentId, payment.clientRequestId);
  }
  if (summarizeReferralLedger(policies, payments).balance !== expectedBalance) throw new Error();
  counts.payments += payments.length;
  counts.referrals++;
}

async function main() {
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    try { check(line); } catch { counts.rejectedRows++; }
  }
  console.log(JSON.stringify(counts));
  if (counts.rejectedRows || !(counts.policies + counts.referrals)) process.exitCode = 1;
}
main().catch(() => { process.exitCode = 1; });

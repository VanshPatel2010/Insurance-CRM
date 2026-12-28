import { describe, it, expect } from "vitest";
import { reconcileAccount, emptyAccount, lastPayment, postPayment, todayIndia, type Account } from "../customerPayments";
import { familyPhone } from "../familyPhone";
import Customer from "@/models/Customer";

const date = "2026-12-01";
const draft = { kind: "advance", date, due: "2026-12-05", amount: "12500.10", note: "TEST" };
const post = (account: Account, changes: Partial<typeof draft> = {}) =>
  postPayment(account, { ...draft, ...changes }, "2026-12-10");

describe("customer receivables", () => {
  it("supports partial payments, rescheduling, settlement and a new advance", () => {
    const first = post(emptyAccount);
    const partial = post(first, { kind: "receipt", amount: "12500.09" });
    expect(partial.balance).toBe(1);
    const moved = post(partial, { kind: "followUp", due: "2026-12-14" });
    expect(moved.due).toBe("2026-12-14");
    expect(moved.balance).toBe(1);
    const closed = post(moved, { kind: "receipt", amount: "0.01", due: "" });
    expect(closed).toMatchObject({ balance: 0, revision: 4, due: "" });
    expect(post(closed).balance).toBe(1250010);
    expect(first.entries).toHaveLength(1);
  });

  it("keeps a correction trail without reversing the same transaction twice", () => {
    const first = post(emptyAccount);
    const paid = post(first, { kind: "receipt" });
    const undone = post(paid, { kind: "reverse" });
    expect(undone.balance).toBe(first.balance);
    expect(undone.entries[2].reverses).toBe(1);
    expect(lastPayment(undone.entries)).toBe(0);
    expect(lastPayment(post(undone, { kind: "reverse" }).entries)).toBe(-1);
    expect(() => post(undone, { kind: "reverse", note: "" })).toThrow();
  });

  it.each(["0", "-1", "12.999", "1e3", "NaN", "", "12,000"])("rejects invalid amount %s", amount => {
    expect(() => post(emptyAccount, { amount })).toThrow();
  });
  it("keeps payment method and reference with the entry", () => {
    const account = postPayment(emptyAccount, { ...draft, mode: "UPI", reference: " TEST-123 " }, date);
    expect(account.entries[0]).toMatchObject({ mode: "UPI", reference: "TEST-123" });
    expect(() => postPayment(account, { ...draft, mode: "invalid" }, date)).toThrow();
  });
  it("rejects overpayment, impossible dates and future payments", () => {
    expect(() => post(post(emptyAccount), { kind: "receipt", amount: "12500.11" })).toThrow();
    expect(() => post(emptyAccount, { due: "2026-02-30" })).toThrow();
    expect(() => post(emptyAccount, { date: "2026-12-11", due: "2026-12-12" })).toThrow();
    expect(() => post(emptyAccount, { due: "2026-11-30" })).toThrow();
  });
  it("round-trips entries through Mongoose without changing referral totals", async () => {
    const record = new Customer({
      agentId: "a".repeat(24), type: "motor", customerName: "Test", phone: "0000000000",
      policyNumber: "TEST", premiumAmount: "20000", premiumPaidByAgency: "250",
      startDate: date, endDate: todayIndia(),
    });
    expect(record.customerAccount).toBeUndefined();
    record.customerAccount = postPayment(emptyAccount, { ...draft, clientRequestId: "retry-id" }, date);
    await record.validate();
    expect(record.toObject().customerAccount.balance).toBe(1250010);
    expect(record.toObject().customerAccount.entries[0].clientRequestId).toBe("retry-id");
    expect(record.premiumPaidByAgency).toBe("250");
  });
});

describe("family numbers", () => {
  it("supports formatted international, local and removed contacts", () => {
    expect(familyPhone("+91 (00000) 00000")).toBe("+910000000000");
    expect(familyPhone("0123456789")).toBe("0123456789");
    expect(familyPhone("")).toBe("");
    expect(familyPhone("invalid")).toBeNull();
    expect(familyPhone("1".repeat(16))).toBeNull();
  });
});

describe("account replay", () => {
  const first = post(emptyAccount);
  const partial = post(first, { kind: "receipt", amount: "12500.09" });
  const moved = post(partial, { kind: "followUp" });
  const correction = post(moved, { kind: "reverse" });
  it("replays historical accounts and reversals in paise", () => {
    expect(reconcileAccount(moved)).toEqual({ advanced: 1250010, received: 1250009 });
    expect(reconcileAccount(correction)).toEqual({ advanced: 1250010, received: 0 });
    expect(reconcileAccount(post(correction, { kind: "reverse" }))).toEqual({ advanced: 0, received: 0 });
  });
  it("detects a mismatched date, damaged history and repeated request IDs", () => {
    expect(reconcileAccount({ ...first, due: date })).toBeNull();
    expect(reconcileAccount({ ...partial, revision: 3 })).toBeNull();
    expect(reconcileAccount({ ...partial, entries: partial.entries.map(e => ({ ...e, clientRequestId: "dup" })) })).toBeNull();
    const invalid = structuredClone(correction);
    invalid.entries[3].reverses = 0;
    expect(reconcileAccount(invalid)).toBeNull();
  });
});

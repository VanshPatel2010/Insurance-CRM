export const paymentModes = ["UPI", "Cash", "Bank transfer", "Cheque", "Card", "Other"];
export type Kind = "advance" | "receipt" | "followUp" | "reverse";
export type PaymentEntry = {
  kind: Kind;
  paise: number;
  date: string;
  due: string;
  note: string;
  recordedAt: string;
  mode?: string;
  reference?: string;
  reverses?: number;
};
export type Account = {
  revision: number;
  balance: number;
  due: string;
  entries: PaymentEntry[];
};
export const emptyAccount: Account = { revision: 0, balance: 0, due: "", entries: [] };
export const paymentLabels = {
  advance: "Agency paid",
  receipt: "Customer repaid",
  followUp: "Follow-up updated",
  reverse: "Correction",
};
export function todayIndia() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}
export function money(paise: number) {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: paise % 100 ? 2 : 0,
  });
}
export function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function toPaise(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) return 0;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function lastPayment(entries: PaymentEntry[]) {
  const reversed = new Set(entries.map(e => e.reverses));
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!reversed.has(i) && ["advance", "receipt"].includes(entries[i].kind)) return i;
  }
  return -1;
}

// Applied to an agent-scoped account. The server checks revision again on write.
export function postPayment(account: Account, input: unknown, today = todayIndia()): Account {
  const { kind, amount, date, due, note, mode = "", reference = "" } = (input ?? {}) as Record<string, unknown>;
  if (kind !== "advance" && kind !== "receipt" && kind !== "followUp" && kind !== "reverse")
    throw new Error("Choose a payment action.");
  if (!validDate(date) || date > today) throw new Error("Enter a valid payment date up to today.");
  if (typeof note !== "string" || note.length > 500) throw new Error("Use up to 500 characters for notes.");
  if (typeof mode !== "string" || (mode && !paymentModes.includes(mode))) throw new Error("Choose a valid payment method.");
  if (typeof reference !== "string" || reference.length > 200) throw new Error("Use up to 200 characters for the reference.");
  let change = 0;
  let reverses: number | undefined;
  if (kind === "reverse") {
    reverses = lastPayment(account.entries);
    if (reverses < 0 || !note.trim()) throw new Error("Select a payment and give a correction reason.");
    change = -account.entries[reverses].paise;
  } else if (kind === "followUp") {
    if (!account.balance) throw new Error("There is no outstanding amount.");
  } else {
    change = toPaise(amount);
    if (!change) throw new Error("Enter a positive amount with up to two decimal places.");
    if (kind === "receipt") change = -change;
  }
  const balance = account.balance + change;
  if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("Repayment exceeds the outstanding amount.");
  if (balance && (!validDate(due) || due < date)) throw new Error("Choose a follow-up date on or after the entry date.");
  const nextDue = balance ? String(due) : "";
  const entry: PaymentEntry = {
    kind, date, paise: change, due: nextDue, note: note.trim(), recordedAt: new Date().toISOString(),
    ...(kind === "receipt" || kind === "advance" ? { mode, reference: reference.trim() } : {}),
    ...(reverses === undefined ? {} : { reverses }),
  };
  return { revision: account.revision + 1, balance, due: nextDue, entries: [...account.entries, entry] };
}

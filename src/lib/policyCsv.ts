import { todayIndia, validDate } from "./businessDates";

export function exportRange(field: string, from: string, to: string) {
  if (!validDate(from) || !validDate(to) || from > to) return null;
  if (field === "createdAt") return { createdAt: {
    $gte: new Date(from + "T00:00:00+05:30"), $lte: new Date(to + "T23:59:59.999+05:30"),
  } };
  if (field === "startDate" || field === "endDate") return { [field]: { $gte: from, $lte: to } };
  return null;
}

export function csvEscape(value: unknown) {
  let text = String(value ?? "").replace(/[\r\n\t\0]/g, " ");
  if (typeof value === "string" && /^\s*[=+@\-＝＋＠－]/u.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export const policyHeader = "\uFEFFAdded (IST),Policy number,Customer,Contact number,Registration number,Type,Insurer,Start date,Expiry date,Premium (INR)\r\n";

export function policyFields(row: Record<string, unknown>) {
  const insurer = row.companyId as { name?: string } | null;
  const details = row.details as { registrationNumber?: string; vehicleReg?: string } | null;
  return {
    added: row.createdAt instanceof Date ? todayIndia(row.createdAt.getTime()) : "",
    policy: row.policyNumber, customer: row.customerName, phone: row.phone,
    registration: row.type === "motor" ? details?.registrationNumber || details?.vehicleReg : "",
    type: row.type, insurer: insurer?.name, start: row.startDate, expiry: row.endDate,
    premium: row.premiumAmount,
  };
}

export function policyRow(row: Record<string, unknown>) {
  return Object.values(policyFields(row)).map(csvEscape).join(",") + "\r\n";
}

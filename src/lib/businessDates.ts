// Policy dates are calendar days. Only convert the clock to India time once.
const dayMs = 86_400_000;
export function todayIndia(now = Date.now()) {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}
export function addDays(day: string, days: number) {
  return new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10);
}
export function renewalWindow(now = Date.now()) {
  const today = todayIndia(now);
  return { today, soon: addDays(today, 30) };
}
export function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

// Keep date-only payments at UTC midnight for compatibility with stored dates.
export function paymentDate(value: unknown) {
  if (typeof value !== "string" || !validDate(value.slice(0, 10)) ||
      (value.length !== 10 && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value))) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || todayIndia(date.getTime()) > addDays(todayIndia(), 1)) return null;
  return date;
}

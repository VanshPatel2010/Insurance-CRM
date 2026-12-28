// Preserve local numbers. An explicit country prefix is kept for international dialing.
export function familyPhone(input: unknown) {
  if (typeof input !== "string") return null;
  const phone = input.replace(/[\s()-]/g, "");
  return !input.trim() || /^\+?\d{6,15}$/.test(phone) ? phone : null;
}

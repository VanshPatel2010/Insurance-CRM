import { createHash } from "node:crypto";
import { loginRateLimit } from "@/lib/rateLimit";

export const tokenDigest = (value: string) => createHash("sha256").update(value).digest("hex");

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && Buffer.byteLength(value) <= 72;
}

export { trustedOrigin } from "./trustedOrigin";

export async function authAllowed(action: string, headers: Headers | Record<string, unknown>, email?: string) {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN)
    return process.env.NODE_ENV !== "production";
  const header = (name: string) => headers instanceof Headers ? headers.get(name) : headers?.[name];
  // Deployment proxy must overwrite forwarded addresses from untrusted clients.
  const ip = String(header("x-real-ip") || header("x-forwarded-for") || "unknown").split(",")[0].trim();
  const keys = ["ip:" + ip];
  if (email) keys.push("account:" + email.trim().toLowerCase());
  try {
    const checks = await Promise.all(keys.map(key => loginRateLimit.limit(action + ":" + tokenDigest(key))));
    return checks.every(result => result.success && result.reason !== "timeout");
  } catch {
    console.error("Authentication rate limiter unavailable");
    return false;
  }
}

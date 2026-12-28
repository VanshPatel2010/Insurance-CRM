export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const required = ["MONGODB_URI", "NEXTAUTH_SECRET", "NEXTAUTH_URL", "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN", "SMTP_HOST"];
  const missing = required.filter(name => !process.env[name]?.trim());
  if (missing.length) throw new Error("Missing required production settings: " + missing.join(", "));
  const { trustedOrigin } = await import("./server/trustedOrigin");
  const auth = new URL(process.env.NEXTAUTH_URL!);
  if (auth.protocol !== "https:" || auth.origin !== trustedOrigin() || process.env.NEXTAUTH_SECRET!.length < 32)
    throw new Error("Check HTTPS app origin, NEXTAUTH_URL and secret length");
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const required = ["MONGODB_URI", "NEXTAUTH_SECRET", "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN", "SMTP_HOST"];
  const missing = required.filter(name => !process.env[name]?.trim());
  if (missing.length) throw new Error("Missing required production settings: " + missing.join(", "));
  const { trustedOrigin, isVercelPreview } = await import("./server/trustedOrigin");
  const origin = trustedOrigin();
  const authUrl = isVercelPreview() ? origin : process.env.NEXTAUTH_URL?.trim() || origin;
  const auth = new URL(authUrl);
  if (auth.username || auth.password || auth.origin !== origin)
    throw new Error("NEXTAUTH_URL and APP_URL must use the same trusted HTTPS origin.");
  if (process.env.NEXTAUTH_SECRET!.trim().length < 32)
    throw new Error("NEXTAUTH_SECRET must be at least 32 characters.");
  // Pin NextAuth to the same trusted URL used for request checks and recovery
  // links. Never derive it from incoming Host or forwarded headers.
  process.env.NEXTAUTH_URL = authUrl;
}

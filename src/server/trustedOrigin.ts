function vercelOrigin() {
  if (process.env.VERCEL !== "1") return undefined;
  // The project production domain is present on previews too.
  const productionHost = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() : undefined;
  const host = productionHost || process.env.VERCEL_URL?.trim();
  if (!host) return undefined;
  if (!/^[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(host))
    throw new Error("Invalid Vercel domain. Configure NEXTAUTH_URL explicitly.");
  return `https://${host}`;
}

export function trustedOrigin() {
  const production = process.env.NODE_ENV === "production";
  const configured = process.env.APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim()
    || process.env.NEXT_PUBLIC_APP_URL?.trim() || (production && vercelOrigin());
  if (production && !configured)
    throw new Error("Set NEXTAUTH_URL to the public HTTPS site URL or enable Vercel system environment variables.");
  const url = new URL(configured || "http://localhost:3000");
  if (url.username || url.password || (url.protocol !== "https:" &&
      (production || url.protocol !== "http:"))) {
    throw new Error("Configure a trusted HTTPS app URL");
  }
  return url.origin;
}

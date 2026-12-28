export function isVercelPreview() {
  return process.env.VERCEL === "1" && process.env.VERCEL_ENV === "preview";
}

function vercelOrigin(host: string) {
  if (!/^[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(host))
    throw new Error("Invalid Vercel domain.");
  return `https://${host}`;
}

// The first origin is used for NextAuth and recovery links.
export function trustedOrigins(): string[] {
  if (isVercelPreview()) {
    const hosts = [process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL]
      .map(host => host?.trim() || "").filter(Boolean);
    if (!hosts.length) throw new Error("Missing Vercel preview domain.");
    return hosts.map(vercelOrigin);
  }

  const productionHost = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() : undefined;
  const host = productionHost || process.env.VERCEL_URL?.trim();
  const production = process.env.NODE_ENV === "production";
  const configured = process.env.APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim()
    || process.env.NEXT_PUBLIC_APP_URL?.trim() || (production && process.env.VERCEL === "1" && host && vercelOrigin(host));
  if (production && !configured)
    throw new Error("Set NEXTAUTH_URL to the public HTTPS site URL or enable Vercel system environment variables.");
  const url = new URL(configured || "http://localhost:3000");
  if (url.username || url.password || (url.protocol !== "https:" &&
      (production || url.protocol !== "http:"))) {
    throw new Error("Configure a trusted HTTPS app URL");
  }
  return [url.origin];
}

export function trustedOrigin() {
  return trustedOrigins()[0];
}

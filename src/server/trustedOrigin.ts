export function trustedOrigin() {
  const configured = process.env.APP_URL || process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  const url = new URL(configured || "http://localhost:3000");
  if (url.username || url.password || (url.protocol !== "https:" &&
      (process.env.NODE_ENV === "production" || url.protocol !== "http:"))) {
    throw new Error("Configure a trusted HTTPS app URL");
  }
  return url.origin;
}

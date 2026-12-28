import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { register } from "@/instrumentation";
import { trustedOrigin } from "@/server/trustedOrigin";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  for (const key of ["MONGODB_URI", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "SMTP_HOST"])
    vi.stubEnv(key, "synthetic");
  vi.stubEnv("NEXTAUTH_SECRET", "x".repeat(32));
  for (const key of ["NEXTAUTH_URL", "APP_URL", "NEXT_PUBLIC_APP_URL"]) vi.stubEnv(key, undefined);
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("VERCEL_BRANCH_URL", undefined);
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "crm.example.invalid");
  vi.stubEnv("VERCEL_URL", "deployment.example.invalid");
});
afterEach(() => vi.unstubAllEnvs());

it("starts on Vercel without NEXTAUTH_URL and pins the canonical production URL", async () => {
  await register();
  expect(process.env.NEXTAUTH_URL).toBe("https://crm.example.invalid");
  expect(trustedOrigin()).toBe(process.env.NEXTAUTH_URL);
});
it("uses the actual preview deployment instead of the production alias", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  await register();
  expect(process.env.NEXTAUTH_URL).toBe("https://deployment.example.invalid");
});
it.each(["APP_URL", "NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"])("honors configured %s", async name => {
  vi.stubEnv(name, "https://custom.example.invalid");
  await register();
  expect(process.env.NEXTAUTH_URL).toBe("https://custom.example.invalid");
});
it("requires a trusted site when platform configuration is unavailable", async () => {
  vi.stubEnv("VERCEL", undefined);
  await expect(register()).rejects.toThrow("NEXTAUTH_URL");
});
it("rejects conflicting or insecure URLs", async () => {
  vi.stubEnv("APP_URL", "https://other.example.invalid");
  vi.stubEnv("NEXTAUTH_URL", "https://crm.example.invalid");
  await expect(register()).rejects.toThrow("same trusted");
  vi.stubEnv("APP_URL", "http://crm.example.invalid");
  await expect(register()).rejects.toThrow("HTTPS");
});
it("keeps mandatory deployment settings enforced", async () => {
  vi.stubEnv("NEXTAUTH_SECRET", undefined);
  await expect(register()).rejects.toThrow("NEXTAUTH_SECRET");
});

it.each(["/api/auth/callback/credentials", "/api/customers"])("isolates preview writes to %s", async path => {
  const branch = "https://testing.example.invalid";
  const production = "https://crm.example.invalid";
  const deployment = "https://deployment.example.invalid";
  const post = (origin: string) => proxy(new NextRequest(origin + path, {
    method: "POST", headers: { origin },
  }));
  vi.stubEnv("VERCEL_BRANCH_URL", "testing.example.invalid");
  for (const key of ["APP_URL", "NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"]) vi.stubEnv(key, production);
  expect((await post(branch)).status).toBe(403);
  expect((await post(deployment)).status).toBe(403);
  expect((await post(production)).status).toBe(200);

  vi.stubEnv("VERCEL_ENV", "preview");
  await register();
  expect(process.env.NEXTAUTH_URL).toBe(branch);
  expect(trustedOrigin()).toBe(branch);
  expect((await post(branch)).status).toBe(200);
  expect((await post(deployment)).status).toBe(200);
  expect((await post(production)).status).toBe(403);
  expect((await post("https://unrelated.vercel.app")).status).toBe(403);
});

it("never falls back to production when preview domains are missing", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_URL", undefined);
  vi.stubEnv("NEXTAUTH_URL", "https://crm.example.invalid");
  await expect(register()).rejects.toThrow("preview domain");
});

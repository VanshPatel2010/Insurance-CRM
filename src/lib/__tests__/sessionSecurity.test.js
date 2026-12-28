import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/authOptions";
import { authAllowed, tokenDigest, validPassword, trustedOrigin } from "@/server/authSecurity";
import { POST as reset } from "@/app/api/auth/reset-password/route";
import { POST as forgot } from "@/app/api/auth/forgot-password/route";
import { proxy } from "@/proxy";

const db = vi.hoisted(() => ({
  find: vi.fn(), reset: vi.fn(), read: vi.fn(), update: vi.fn(), mail: vi.fn(), verify: vi.fn(), limit: vi.fn(),
}));
vi.mock("@/lib/mongodb", () => ({ connectDB: vi.fn() }));
vi.mock("@/models/Agent", () => ({ default: {
  findById: db.find, findOneAndUpdate: db.reset, findOne: db.read, updateOne: db.update,
} }));
vi.mock("@/lib/email", () => ({ sendPasswordResetEmail: db.mail, sendVerificationEmail: db.verify }));
vi.mock("@/lib/rateLimit", () => ({ loginRateLimit: { limit: db.limit } }));
vi.mock("bcryptjs", () => ({ default: { hash: async () => "synthetic-hash" } }));
const id = "a".repeat(24);
const user = { id, sessionVersion: 1, isAdmin: false, isVerified: true, subscriptionStatus: "active" };
const request = body => new NextRequest("http://localhost/api/auth/reset-password", {
  method: "POST", body: JSON.stringify(body), headers: { origin: "http://localhost" },
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
});
afterEach(() => vi.unstubAllEnvs());
it.each([
  ["active", user, true],
  ["unverified", { ...user, isVerified: false }, false],
  ["suspended", { ...user, subscriptionStatus: "suspended" }, false],
  ["revoked", { ...user, sessionVersion: 2 }, false],
  ["deleted", null, false],
  ["demoted", user, false],
])("checks %s account on session use", async (name, current, allowed) => {
  db.find.mockReturnValue({ select: () => ({ lean: async () => current }) });
  const token = await authOptions.callbacks.jwt({ token: {}, user: { ...user, isAdmin: name === "demoted" } });
  const check = authOptions.callbacks.jwt({ token });
  if (allowed) await expect(check).resolves.toMatchObject({ id });
  else await expect(check).rejects.toThrow("Session expired");
});
it("refuses unversioned sessions", async () => {
  await expect(authOptions.callbacks.jwt({ token: { id } })).rejects.toThrow();
});
it("requires a verified password reset token and consumes it in one write", async () => {
  db.read.mockResolvedValue({ _id: id, isVerified: true, email: "test@example.invalid" });
  db.update.mockResolvedValue({ matchedCount: 1 });
  await forgot(request({ email: "test@example.invalid" }));
  const token = db.mail.mock.calls[0][1];
  expect(db.update.mock.calls[0][1].$set.resetPasswordToken).toEqual(tokenDigest(token));
  db.reset.mockResolvedValueOnce(user).mockResolvedValueOnce(null);
  const data = { token, password: "synthetic-only" };
  expect((await reset(request(data))).status).toBe(200);
  const [filter, update] = db.reset.mock.calls[0];
  expect(filter.resetPasswordToken).toBe(tokenDigest(token));
  expect(filter.resetPasswordExpires.$gt).toBeGreaterThan(0);
  expect(update.$inc.sessionVersion).toBe(1);
  expect(update.$unset.resetPasswordToken).toBe(1);
  expect((await reset(request(data))).status).toBe(400);
});
it("reissues verification for an unverified account", async () => {
  db.read.mockResolvedValue({ _id: id, isVerified: false, email: "test@example.invalid" });
  db.update.mockResolvedValue({ matchedCount: 1 });
  await forgot(request({ email: "test@example.invalid" }));
  expect(db.mail).not.toHaveBeenCalled();
  expect(db.update.mock.calls[0][1].$set.verificationToken).toBe(tokenDigest(db.verify.mock.calls[0][1]));
});
it("uses only configured origin for recovery and local redirects", async () => {
  vi.stubEnv("APP_URL", "https://crm.example.invalid");
  const baseUrl = trustedOrigin();
  expect(baseUrl).toBe("https://crm.example.invalid");
  expect(await authOptions.callbacks.redirect({ url: "https://other.invalid/", baseUrl })).toBe(baseUrl + "/dashboard");
});
it("blocks cross-origin writes and disables private caching", async () => {
  const req = request({});
  req.headers.set("origin", "https://other.invalid");
  expect((await proxy(req)).status).toBe(403);
  expect((await proxy(request({}))).headers.get("cache-control")).toContain("no-store");
});
it("limits account and IP independently without raw email", async () => {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.invalid");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test");
  db.limit.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });
  expect(await authAllowed("login", {}, "test@example.invalid")).toBe(false);
  expect(db.limit).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(db.limit.mock.calls)).not.toContain("example.invalid");
});
it("bounds password size consistently", () => {
  expect(validPassword("1234567")).toBe(false);
  expect(validPassword("synthetic-only")).toBe(true);
  expect(validPassword("é".repeat(37))).toBe(false);
});

it("expires a continuously refreshed session after eight hours", async () => {
  const token = await authOptions.callbacks.jwt({ token: {}, user });
  token.signedInAt -= 8 * 60 * 60 * 1000;
  await expect(authOptions.callbacks.jwt({ token })).rejects.toThrow();
});
it("does not reuse the previous agent's data even for identical query keys", async () => {
  const { createAccountCache } = await import("@/lib/accountCache");
  const first = createAccountCache();
  const second = createAccountCache();
  const key = ["customers", { page: 1 }];
  first.setQueryData(key, ["Synthetic A"]);
  expect(second.getQueryData(key)).toBeUndefined();
  second.setQueryData(key, ["Synthetic B"]);
  first.clear();
  expect(first.getQueryData(key)).toBeUndefined();
  expect(second.getQueryData(key)).toEqual(["Synthetic B"]);
  second.clear();
});
it("production denies authentication when the limiter is unconfigured", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(await authAllowed("login", {}, "test@example.invalid")).toBe(false);
});
it("production refuses untrusted recovery link settings", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_URL", "http://example.invalid");
  expect(() => trustedOrigin()).toThrow();
});
it("requires an origin for cookie-bearing changes", async () => {
  const req = request({});
  req.headers.delete("origin");
  req.headers.set("cookie", "synthetic=true");
  expect((await proxy(req)).status).toBe(403);
});

it("uses the explicit loopback origin for a local sign-in", async () => {
  vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3100");
  const req = request({});
  req.headers.set("origin", "http://127.0.0.1:3100");
  expect((await proxy(req)).status).toBe(200);
  req.headers.set("origin", "http://127.0.0.1:3101");
  expect((await proxy(req)).status).toBe(403);
});

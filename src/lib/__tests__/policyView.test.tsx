import PaymentList from "@/app/dashboard/payments/PaymentList";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expiryPreview, isCurrentSection, policyFilter } from "../policyView";
import { todayIndia, money } from "../customerPayments";
import { navLinks } from "@/components/navigation";
import DashboardClient from "@/app/dashboard/DashboardClient";
import CustomersContent from "@/app/dashboard/customers/CustomersContent";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({}),
}));

const row = {
  _id: "test", customerName: "Synthetic record", type: "motor",
  policyNumber: "TEST-001", endDate: "2030-01-01", daysUntilExpiry: 0,
  premiumAmount: "12000", phone: "0000000000",
};

describe("agent workspace", () => {
  it("treats a full preview as a lower bound", () => {
    expect([0, 1, 9, 10].map(expiryPreview)).toEqual(["0", "1", "9", "10+"]);
  });

  it("shows the renewal queue before reporting with a route to the complete list", () => {
    const expiring = Array.from({ length: 10 }, (_, n) => ({ ...row, _id: String(n) }));
    const html = renderToStaticMarkup(<DashboardClient initialData={{
      total: 14, typeCountMap: { motor: 14 }, expiring, recent: [], totalPremium: 12000,
    }} />);
    expect(html).toContain("10+");
    expect(html).toContain("Due today");
    expect(html).toContain("/dashboard/customers?filter=expiring");
    expect(html.indexOf("Expiring Soon")).toBeGreaterThan(0);
    expect(html.indexOf("Expiring Soon")).toBeLessThan(html.indexOf("Policy Type Breakdown"));
  });

  it("selects just one navigation entry for creation and nested details", () => {
    const current = (path: string) => navLinks.filter(link => isCurrentSection(path, link.href)).map(link => link.label);
    expect(current("/dashboard/customers/new")).toEqual(["Add Policy"]);
    expect(current("/dashboard/customers/test")).toEqual(["Policies"]);
    expect(current("/dashboard/claims/test")).toEqual(["Claims"]);
  });

  it("only accepts known policy types in links", () => {
    expect(policyFilter("personal-accident")).toBe("personal-accident");
    expect(policyFilter("unknown")).toBe("all");
    expect(policyFilter(null)).toBe("all");
  });

  const queryKey = ["customers", { page: 1, search: "", typeFilter: "all", statusFilter: "all" }];
  function renderList(client: QueryClient) {
    return renderToStaticMarkup(<QueryClientProvider client={client}><CustomersContent /></QueryClientProvider>);
  }
  it("shows the amount and due-today action for a saved advance", () => {
    const client = new QueryClient();
    client.setQueryData(queryKey, { total: 1, customers: [
      { ...row, customerAccount: { balance: 350000, due: todayIndia() } },
    ] });
    const html = renderList(client);
    expect(html).toContain(money(350000));
    expect(html).toContain("Due today ");
    expect(html).toContain("/dashboard/customers/test#payments");
    expect(html).toContain('value="all">All payments');
  });

  it("offers recovery instead of suggesting creation after a failed lookup", async () => {
    // Keep the preloaded failed query settled during the server render.
    const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    await client.prefetchQuery({ queryKey, retry: false, queryFn: async () => { throw new Error("offline"); } });
    const html = renderList(client);
    expect(html).toContain("Retry");
    expect(html).not.toContain("No policies yet");
  });

  it("distinguishes a successful empty result from an error", () => {
    const client = new QueryClient();
    client.setQueryData(queryKey, { total: 0, customers: [] });
    expect(renderList(client)).toContain("No policies yet");
  });

  it("preserves actionable records after refresh failure", async () => {
    const client = new QueryClient();
    client.setQueryData(queryKey, { total: 1, customers: [row] });
    await client.prefetchQuery({ queryKey, retry: false, queryFn: async () => { throw new Error("offline"); } });
    const html = renderList(client);
    expect(html).toContain("Showing previous results");
    expect(html).toContain("/dashboard/customers/test");
    expect(html.indexOf("Synthetic record")).toBeLessThan(html.indexOf("Premium by Company"));
  });
});

it("renders each payment queue with the correct account and action", () => {
  const client = new QueryClient();
  client.setQueryData(["customers", "payments", "pending", "", 1, todayIndia()], {
    kind: "customers", customers: [{ ...row, customerAccount: { balance: 12345, due: todayIndia() } }], total: 1,
  });
  client.setQueryData(["referral-payments"], { kind: "referrals", referrals: [
    { _id: "r", name: "Test referral", balanceDirection: "agency_pays", amountDue: 125 },
  ] });
  for (const kind of ["customers", "referrals"] as const) {
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><PaymentList kind={kind} /></QueryClientProvider>);
    expect(html).toContain(kind === "customers" ? "/dashboard/payments/customers/test" : "/dashboard/payments/referrals/r");
    expect(html).toContain(kind === "customers" ? "Due today" : "To pay");
  }
});

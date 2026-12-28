import { expect, it, vi } from "vitest";
import { renewalWindow } from "../businessDates";
import { getStatus, daysUntilExpiry } from "../utils";

it("rolls renewals over at India midnight and keeps day 30 inclusive", () => {
  const midnight = Date.parse("2026-12-31T18:30:00Z");
  expect(renewalWindow(midnight - 1)).toEqual({ today: "2026-12-31", soon: "2027-01-30" });
  expect(renewalWindow(midnight)).toEqual({ today: "2027-01-01", soon: "2027-01-31" });
  vi.useFakeTimers().setSystemTime(midnight);
  try {
    expect(daysUntilExpiry("2027-01-01")).toBe(0);
    expect(getStatus("2026-12-31")).toBe("Expired");
    expect(getStatus("2027-01-31")).toBe("Expiring Soon");
    expect(getStatus("2027-02-01")).toBe("Active");
  } finally { vi.useRealTimers(); }
});

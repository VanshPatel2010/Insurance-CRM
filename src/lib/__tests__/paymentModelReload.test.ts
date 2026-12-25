import mongoose from "mongoose";
import { expect, it, vi } from "vitest";
import { emptyAccount, postPayment, todayIndia } from "../customerPayments";

it("retains today's payment when the process still has a pre-payment Customer model", async () => {
  const previous = mongoose.models.Customer;
  if (previous) mongoose.deleteModel("Customer");
  try {
    const legacy = mongoose.model("Customer", new mongoose.Schema({ policyNumber: String }));
    const date = todayIndia();
    const customerAccount = postPayment(emptyAccount, {
      date, due: date, kind: "advance", amount: "3500", note: "",
    });
    const data = { policyNumber: "TEST-RELOAD", customerAccount };
    expect(new legacy(data).get("customerAccount")).toBeUndefined();
    vi.resetModules();
    const { default: Customer } = await import("@/models/Customer");
    const record = new Customer(data).toObject();
    expect(record.customerAccount).toMatchObject({ balance: 350000, due: date, revision: 1 });
    expect(record.customerAccount.entries).toHaveLength(1);
  } finally {
    if (mongoose.models.Customer) mongoose.deleteModel("Customer");
    if (previous) mongoose.model("Customer", previous.schema);
  }
});

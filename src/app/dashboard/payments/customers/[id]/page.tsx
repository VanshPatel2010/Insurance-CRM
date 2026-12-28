"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CustomerPayments from "@/components/CustomerPayments";
import { QueryError } from "@/components/Workspace";
import type { CustomerDoc } from "@/lib/storage";
import type { Account } from "@/lib/customerPayments";

type PaymentPolicy = Pick<CustomerDoc, "customerName" | "policyNumber" | "type"> & { customerAccount?: Account };

async function loadPaymentPolicy(id: string): Promise<PaymentPolicy> {
  const res = await fetch(`/api/customers/${encodeURIComponent(id)}/payments`, { cache: "no-store" });
  if (!res.ok) throw new Error("Account unavailable");
  return res.json();
}

export default function CustomerLedgerPage() {
  const { id } = useParams<{ id: string }>();
  const client = useQueryClient();
  const queryKey = ["payment-detail", id];
  const query = useQuery({ queryKey, queryFn: () => loadPaymentPolicy(id), staleTime: 0, gcTime: 0 });
  const row = query.data;
  return <>
    <Link href="/dashboard/payments" className="btn btn-ghost">← Customer payments</Link>
    {query.isError ? <QueryError busy={query.isFetching} retry={query.refetch}>Could not load this policy.</QueryError>
      : !row ? <p role="status">Loading payment history…</p> : <>
        <div className="page-header">
          <div className="page-header-left"><h1>{row.customerName}</h1><p>{row.policyNumber} · {row.type}</p></div>
          <Link className="btn btn-outline" href={`/dashboard/customers/${id}`}>View policy</Link>
        </div>
        <CustomerPayments key={id} id={id} initial={row.customerAccount}
          onSaved={customerAccount => client.setQueryData<PaymentPolicy>(queryKey, { ...row, customerAccount })} />
      </>}
  </>;
}

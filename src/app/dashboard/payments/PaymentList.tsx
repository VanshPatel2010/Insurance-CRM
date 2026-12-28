"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Search, ChevronRight } from "lucide-react";
import { PageHeader, QueryError } from "@/components/Workspace";
import { getAllCustomers, getReferrals } from "@/lib/storage";
import { money, todayIndia } from "@/lib/customerPayments";
import { formatCurrency, formatDate } from "@/lib/utils";

const filters = {
  customers: [["pending", "Outstanding"], ["due", "Due today or overdue"], ["settled", "Settled"],
    ["all", "All payments"], ["", "All policies · record a payment"]],
  referrals: [["", "All referrals"], ["referral_pays", "To collect"], ["agency_pays", "To pay"], ["settled", "Settled"]],
};
const limit = 20;
export default function PaymentList({ kind }: { kind: keyof typeof filters }) {
  const customer = kind === "customers";
  const [status, setStatus] = useState(customer ? "pending" : "");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(input.trim()); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [input]);
  const today = todayIndia();
  const query = useQuery({
    queryKey: customer ? ["customers", "payments", status, search, page, today] : ["referral-payments"],
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      if (!customer) return { kind: "referrals" as const, ...await getReferrals() };
      return { kind: "customers" as const, ...await getAllCustomers({ payments: status, order: "due", search, page, limit }) };
    },
  });
  const data = query.data;
  const referrals = data?.kind === "referrals" ? data.referrals.filter(row =>
    (!status || row.balanceDirection === status) &&
    [row.name, row.phone].some(v => v?.toLowerCase().includes(search.toLowerCase()))) : [];
  const total = data?.kind === "customers" ? data.total : referrals.length;
  const rows = data?.kind === "customers" ? data.customers.map(row => {
    const balance = row.customerAccount?.balance;
    const due = row.customerAccount?.due;
    return { id: row._id, name: row.customerName, detail: row.policyNumber,
      value: balance == null ? "—" : money(balance),
      label: balance == null ? "No payments" : !balance ? "Settled" : !due ? "Check date" :
        due === today ? "Due today" : (due < today ? "Overdue · " : "") + formatDate(due),
      urgent: !!balance && !!due && due <= today };
  }) : referrals.slice((page - 1) * limit, page * limit).map(row => ({
    id: row._id, name: row.name, detail: row.phone || "Referral member",
    value: formatCurrency(row.amountDue ?? 0), urgent: false,
    label: row.balanceDirection === "agency_pays" ? "To pay" : row.balanceDirection === "referral_pays" ? "To collect" : "Settled",
  }));
  const pages = Math.max(1, Math.ceil(total / limit));
  return <div className="ledger-list">
    <PageHeader title="Payments" subtitle={customer ? "Track agency advances, repayments and follow-ups." : "Record money sent to or received from referral members."}
      updated={query.dataUpdatedAt} busy={query.isFetching} refresh={query.refetch}>
      {customer && <button className="btn btn-primary" onClick={() => { setStatus(""); setPage(1); document.getElementById("ledger-search")?.focus(); }}>Record payment</button>}
    </PageHeader>
    <nav aria-label="Payment accounts" className="ledger-nav">
      <Link aria-current={customer ? "page" : undefined} href="/dashboard/payments">Customers</Link>
      <Link aria-current={!customer ? "page" : undefined} href="/dashboard/payments/referrals">Referrals</Link>
    </nav>
    <div className="filter-bar">
      <div className="search-input-wrapper">
        <Search className="search-icon" size={16} />
        <input className="search-input" id="ledger-search" type="search" value={input} onChange={e => setInput(e.target.value)}
          aria-label="Search accounts" placeholder={customer ? "Name, phone or policy number" : "Name or phone"} />
      </div>
      <select aria-label="Payment status" className="filter-select" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
        {filters[kind].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {query.isError ? <QueryError busy={query.isFetching} retry={query.refetch}>Could not load accounts.</QueryError>
      : !data ? <p role="status">Loading accounts…</p> : <section className="card">
        <div className="card-header"><h2 className="card-title">{customer ? "Policies" : "Referral members"} · {total}</h2>
          <span className="form-hint">{customer && !status ? "Select a policy to record a payment" : "Select an account to manage payments"}</span>
        </div>
        {!rows.length && <div className="card-body" role="status">No matching accounts. Try a different filter or search.</div>}
        {rows.map(row => <Link className="ledger-row" key={row.id} href={`/dashboard/payments/${kind}/${row.id}`}>
          <span><strong>{row.name}</strong><small>{row.detail}</small></span>
          <span><strong>{row.value}</strong><small className={row.urgent ? "ledger-urgent" : ""}>{row.label}</small></span>
          <ChevronRight size={17} aria-hidden />
        </Link>)}
        {(pages > 1 || page > 1) && <div className="card-header">
          <button className="btn btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="btn btn-outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </section>}
  </div>;
}

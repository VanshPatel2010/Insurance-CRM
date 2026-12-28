"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  getAllCustomers,
  deleteCustomer,
  getCompanyPremiumSummary,
  CustomerDoc,
} from "@/lib/storage";
import { getStatus, formatCurrency, formatDate } from "@/lib/utils";
import { PolicyType } from "@/lib/types";
import PolicyBadge from "@/components/PolicyBadge";
import StatusBadge from "@/components/StatusBadge";
import {
  Plus,
  Search,
  Eye,
  Pencil,
  Trash2,
  AlertTriangle,
  X,
  ChevronLeft,
  ChevronRight,
  Users,
  Building2,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader, Dialog, QueryError } from "@/components/Workspace";
import { money, todayIndia } from "@/lib/customerPayments";
import PolicyDownload from "./PolicyDownload";
import { policyFilter } from "@/lib/policyView";

type FilterType = "all" | PolicyType;
type FilterStatus = "all" | "Active" | "Expired" | "Expiring Soon";
type PremiumRangeMode = "current-year" | "previous-year" | "all-time" | "custom";

const CURRENT_YEAR = Number(todayIndia().slice(0, 4));

function yearRange(year: number) {
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  };
}

function BalanceLink({ policy }: { policy: CustomerDoc }) {
  const account = policy.customerAccount;
  if (account?.balance == null) return null;
  const today = todayIndia();
  const due = account.due || "";
  const label = due < today ? "Overdue" : due === today ? "Due today" : "Due";
  return (
    <Link className="balance-link" href={`/dashboard/customers/${policy._id}#payments`}
      onClick={event => event.stopPropagation()}>
      {account.balance > 0 ? `${money(account.balance)} · ${label} ${formatDate(due)}` : "Settled"}
    </Link>
  );
}

export default function CustomersContent() {
  const searchParams = useSearchParams();
  const type = policyFilter(searchParams.get("type"));
  const status = searchParams.get("filter") === "expiring" ? "Expiring Soon" : "all";
  return <PolicyResults key={`${type}-${status}`} type={type} status={status} />;
}

function PolicyResults({ type, status }: { type: FilterType; status: FilterStatus }) {
  const queryClient  = useQueryClient();
  const router       = useRouter();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<FilterType>(type);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>(status);
  const [premiumRangeMode, setPremiumRangeMode] =
    useState<PremiumRangeMode>("current-year");
  const [premiumRange, setPremiumRange] = useState(yearRange(CURRENT_YEAR));
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [payments, setPayments] = useState("");
  const [groupByFamily, setGroupByFamily] = useState(false);

  // Debounced search val for the query key
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  function handleSearchChange(val: string) {
    setSearch(val);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(val);
    }, 400);
  }

  const listKey = ["customers", { page, search: debouncedSearch, typeFilter, statusFilter, payments: payments || undefined }];
  // React Query Fetcher
  const { data, dataUpdatedAt, isFetching, refetch, isError } = useQuery(
    {
      queryKey: listKey,
      queryFn: async () => {
        return getAllCustomers({
          search: debouncedSearch || undefined,
          payments: payments || undefined,
          type: typeFilter !== "all" ? typeFilter : undefined,
          status: statusFilter !== "all" ? statusFilter : undefined,
          page: page,
          limit: 20,
        });
      },
      staleTime: 0,
    },
  );

  const companySummaryQuery = useQuery({
    queryKey: [
      "company-premium-summary",
      {
        from: premiumRangeMode === "all-time" ? "" : premiumRange.from,
        to: premiumRangeMode === "all-time" ? "" : premiumRange.to,
      },
    ],
    queryFn: () =>
      getCompanyPremiumSummary(
        premiumRangeMode === "all-time"
          ? {}
          : { from: premiumRange.from, to: premiumRange.to },
      ),
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: deleteCustomer,
    onMutate: async (deletedId) => {
      // Optimistic UI update
      await queryClient.cancelQueries({ queryKey: ["customers"] });
      const previousData = queryClient.getQueryData(listKey);

      queryClient.setQueryData(
        listKey,
        (old: any) => {
          if (!old) return old;
          return {
            ...old,
            total: old.total - 1,
            customers: old.customers.filter((c: any) => c._id !== deletedId),
          };
        },
      );
      return { previousData };
    },
    onError: (err, deletedId, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(
          listKey,
          context.previousData,
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-stats"] });
      queryClient.invalidateQueries({ queryKey: ["company-premium-summary"] });
      setDeleteConfirm(null);
    },
  });

  function setQuickPremiumRange(mode: PremiumRangeMode) {
    setPremiumRangeMode(mode);
    if (mode === "current-year") setPremiumRange(yearRange(CURRENT_YEAR));
    if (mode === "previous-year") setPremiumRange(yearRange(CURRENT_YEAR - 1));
  }

  function handleDelete(id: string) {
    mutation.mutate(id);
  }

  function clearFilters() {
    clearTimeout(searchTimer.current);
    setSearch("");
    setPayments("");
    setDebouncedSearch("");
    setTypeFilter("all");
    setStatusFilter("all");
    setPage(1);
  }

  const hasFilters = payments || search || typeFilter !== "all" || statusFilter !== "all";
  const customers = data?.customers || [];
  const total = data?.total || 0;
  const totalPages = data?.totalPages || 1;
  const familyGroups = customers.reduce((acc: any[], policy: any) => {
    const family = policy.familyGroupId;
    if (!family?._id) return acc;
    let group = acc.find((item) => item.id === family._id);
    if (!group) {
      group = {
        id: family._id,
        familyName: family.familyName,
        primaryPolicyholderName: family.primaryPolicyholderName,
        primaryPhone: family.primaryPhone,
        policies: [],
        totalPremium: 0,
        renewalAlerts: 0,
      };
      acc.push(group);
    }
    group.policies.push(policy);
    group.totalPremium += Number(String(policy.premiumAmount ?? "0").replace(/[^0-9.-]/g, "")) || 0;
    if (getStatus(policy.endDate) === "Expiring Soon") group.renewalAlerts += 1;
    return acc;
  }, []);
  const ungroupedPolicies = customers.filter((policy: any) => !policy.familyGroupId?._id);

  const selected = customers.find(policy => policy._id === deleteConfirm);

  return (
    <div className="policy-workspace">
      <PageHeader title="Policies" busy={isFetching} updated={dataUpdatedAt}
        subtitle={data ? `${total} ${total === 1 ? "policy" : "policies"}${groupByFamily ? " · Families grouped on this page" : " · Newest added first"}` : isError ? "Results unavailable" : "Loading policies…"}
        refresh={() => refetch()}>
        <PolicyDownload filters={{ search, type: typeFilter, status: statusFilter, payments }} />
        <Link href="/dashboard/customers/new" className="btn btn-primary">
          <Plus size={16} /> Add policy
        </Link>
      </PageHeader>

      {/* Filter Bar */}
      <div className="filter-bar">
        <div className="search-input-wrapper">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder="Search by name, phone, or policy number…"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            aria-label="Search by customer, phone or policy number"
            id="customer-search"
          />
        </div>

        <select
          className="filter-select"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as FilterType);
            setPage(1);
          }}
          aria-label="Policy type"
          id="type-filter"
        >
          <option value="all">All Types</option>
          <option value="motor">Motor</option>
          <option value="medical">Medical</option>
          <option value="fire">Fire</option>
          <option value="life">Life</option>
          <option value="personal-accident">Personal Accident</option>
          <option value="marine">Marine Insurance</option>
          <option value="workman-compensation">Workman Compensation</option>
          <option value="travel">Travel</option>
        </select>

        <select
          className="filter-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as FilterStatus);
            setPage(1);
          }}
          aria-label="Policy status"
          id="status-filter"
        >
          <option value="all">All Status</option>
          <option value="Active">Active</option>
          <option value="Expiring Soon">Expiring Soon</option>
          <option value="Expired">Expired</option>
        </select>

        <select className="filter-select" aria-label="Customer payments" value={payments}
          onChange={event => { setPayments(event.target.value); setPage(1); setGroupByFamily(false); }}>
          <option value="">All policies</option>
          <option value="all">All payments</option>
          <option value="due">Due today or overdue</option>
          <option value="pending">All outstanding</option>
          <option value="settled">Settled</option>
        </select>
        {hasFilters && (
          <button className="btn btn-ghost btn-sm" onClick={clearFilters}>
            <X size={14} /> Clear
          </button>
        )}

        <button
          className={`btn btn-sm ${groupByFamily ? "btn-primary" : "btn-ghost"}`}
          aria-pressed={groupByFamily}
          onClick={() => setGroupByFamily((value) => !value)}
        >
          <Users size={14} /> Group by Family
        </button>
      </div>

      {(payments === "pending" || payments === "due") && (
        <p className="form-hint" style={{ marginBottom: 12 }}>
          Earliest follow-ups first · India time. Open the balance to record a repayment or change the date.
        </p>
      )}
      {mutation.isError && (
        <div className="alert alert-danger workspace-error" role="alert">
          Could not delete the policy. Refresh to check its status.
          <button className="btn btn-ghost" onClick={() => mutation.reset()}>Dismiss</button>
        </div>
      )}
      {isError && (
        <QueryError busy={isFetching} retry={() => refetch()}>
          {data ? "Refresh failed. Showing previous results." : "Could not load policies."}
        </QueryError>
      )}

      {isError && !customers.length ? null : isFetching && !data ? (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Customer</th><th>Type</th><th>Policy Number</th>
                <th>Premium</th><th>Expiry Date</th><th>Status</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }).map((_, i) => (
                <tr key={i} className="skeleton-row">
                  <td><div className="skeleton" /><div className="skeleton" /></td>
                  <td><div className="skeleton" style={{ width: 70 }} /></td>
                  <td><div className="skeleton" style={{ width: 90 }} /></td>
                  <td><div className="skeleton" style={{ width: 60 }} /></td>
                  <td><div className="skeleton" style={{ width: 75 }} /></td>
                  <td><div className="skeleton" style={{ width: 55 }} /></td>
                  <td><div className="skeleton" style={{ width: 50 }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : customers.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state-icon">🔍</div>
            <h3>
              {total === 0 && !hasFilters
                ? "No policies yet"
                : "No results found"}
            </h3>
            <p>
              {total === 0 && !hasFilters
                ? "Add your first customer policy to get started."
                : payments
                  ? "No matching customer payments. Clear other filters or open the policy to check its payment history."
                  : "Try adjusting your search or filter criteria."}
            </p>
            {total === 0 && !hasFilters && (
              <Link
                href="/dashboard/customers/new"
                className="btn btn-primary btn-sm"
                style={{ marginTop: 14 }}
              >
                <Plus size={14} /> Add policy
              </Link>
            )}
          </div>
        </div>
      ) : groupByFamily ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {familyGroups.map((group) => (
            <div className="card" key={group.id}>
              <div className="card-header">
                <div>
                  <div className="card-title">{group.familyName}</div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Primary: {group.primaryPolicyholderName}
                    {group.primaryPhone && <a href={`tel:${group.primaryPhone}`}> · {group.primaryPhone}</a>}
                  </div>
                </div>
                <Link
                  href={`/dashboard/families/${group.id}`}
                  className="btn btn-outline btn-sm"
                >
                  View Family
                </Link>
              </div>
              <div className="card-body">
                <div className="stat-grid" style={{ marginBottom: 16 }}>
                  <div className="stat-card">
                    <div className="stat-card-value">{group.policies.length}</div>
                    <div className="stat-card-label">Policies</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-card-value">
                      {formatCurrency(group.totalPremium)}
                    </div>
                    <div className="stat-card-label">Combined Premium</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-card-value">{group.renewalAlerts}</div>
                    <div className="stat-card-label">Renewal Alerts</div>
                  </div>
                </div>
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>Type</th>
                        <th>Policy Number</th>
                        <th>Premium</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.policies.map((p: any) => (
                        <tr key={p._id}>
                          <td>
                            <div className="td-name">
                              {p.familyMemberName || p.customerName}
                            </div>
                            <div className="td-muted">
                              {p.familyRelationship || p.phone}
                            </div>
                            <BalanceLink policy={p} />
                          </td>
                          <td><PolicyBadge type={p.type} /></td>
                          <td style={{ fontFamily: "monospace", fontSize: 13 }}>
                            {p.policyNumber || "—"}
                          </td>
                          <td className="policy-amount">{formatCurrency(p.premiumAmount)}</td>
                          <td><StatusBadge status={getStatus(p.endDate)} /></td>
                          <td>
                            <Link
                              href={`/dashboard/customers/${p._id}`}
                              className="btn btn-sm btn-ghost"
                            >
                              <Eye size={13} aria-label="View policy" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ))}

          {ungroupedPolicies.length > 0 && (
            <div className="card">
              <div className="card-header">
                <span className="card-title">Ungrouped Policies</span>
              </div>
              <div className="card-body">
                <div className="table-wrapper">
                  <table>
                    <tbody>
                      {ungroupedPolicies.map((p: any) => (
                        <tr key={p._id}>
                          <td>
                            <Link className="td-name" href={`/dashboard/customers/${p._id}`}
                          onClick={event => event.stopPropagation()}>{p.customerName}</Link>
                            <div className="td-muted">
                          <a href={`tel:${/^\d{11,15}$/.test(p.phone) ? "+" : ""}${p.phone}`}
                            onClick={event => event.stopPropagation()}>{p.phone}</a>
                        </div>
                        <BalanceLink policy={p} />
                          </td>
                          <td><PolicyBadge type={p.type} /></td>
                          <td>{p.policyNumber}</td>
                          <td className="policy-amount">{formatCurrency(p.premiumAmount)}</td>
                          <td><StatusBadge status={getStatus(p.endDate)} /></td>
                          <td>
                            <Link
                              href={`/dashboard/customers/${p._id}`}
                              className="btn btn-sm btn-ghost"
                            >
                              <Eye size={13} aria-label="View policy" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
          <div className="table-wrapper policy-results">
            <table aria-label="Policies">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Type</th>
                  <th>Policy Number</th>
                  <th>Premium</th>
                  <th>Expiry Date</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((p: any) => {
                  const status = getStatus(p.endDate);
                  return (
                    <tr
                      key={p._id}
                      className="clickable-row"
                      onClick={() => router.push(`/dashboard/customers/${p._id}`)}
                      style={{
                        opacity: mutation.isPending && mutation.variables === p._id ? 0.5 : 1,
                      }}
                    >
                      <td>
                        <Link className="td-name" href={`/dashboard/customers/${p._id}`}
                          onClick={event => event.stopPropagation()}>{p.customerName}</Link>
                        <div className="td-muted">
                          <a href={`tel:${/^\d{11,15}$/.test(p.phone) ? "+" : ""}${p.phone}`}
                            onClick={event => event.stopPropagation()}>{p.phone}</a>
                        </div>
                        <BalanceLink policy={p} />
                      </td>
                      <td>
                        <PolicyBadge type={p.type} />
                      </td>
                      <td style={{ fontFamily: "monospace", fontSize: 13 }}>
                        {p.policyNumber || "—"}
                      </td>
                      <td className="policy-amount">{formatCurrency(p.premiumAmount)}</td>
                      <td>
                        {formatDate(p.endDate)}
                        {status === "Expiring Soon" && (
                          <span
                            style={{
                              display: "block",
                              fontSize: 11,
                              color: "var(--fire)",
                              marginTop: 2,
                              fontWeight: 600,
                            }}
                          >
                            <AlertTriangle
                              size={10}
                              style={{
                                marginRight: 3,
                                verticalAlign: "middle",
                              }}
                            />
                            Expiring soon
                          </span>
                        )}
                      </td>
                      <td>
                        <StatusBadge status={status} />
                      </td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="td-actions">
                          <Link
                            href={`/dashboard/customers/${p._id}`}
                            className="btn btn-sm btn-ghost"
                            aria-label={`View policy ${p.policyNumber || p.customerName}`}
                            title="View"
                          >
                            <Eye size={13} />
                          </Link>
                          <Link
                            href={`/dashboard/customers/new?id=${p._id}`}
                            className="btn btn-sm btn-outline"
                            aria-label={`Edit policy ${p.policyNumber || p.customerName}`}
                            title="Edit"
                          >
                            <Pencil size={13} />
                          </Link>
                          <button
                            className="btn btn-sm btn-danger"
                            aria-label={`Delete policy ${p.policyNumber || p.customerName}`}
                            title={p.customerAccount?.balance > 0 ? "Settle the customer balance first" : "Delete"}
                            onClick={() => setDeleteConfirm(p._id)}
                            disabled={mutation.isPending || p.customerAccount?.balance > 0}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
      )}

      {/* Pagination */}
      {customers.length > 0 && totalPages > 1 && (
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 12,
            marginTop: 16,
          }}
        >
          <button
            className="btn btn-ghost btn-sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn-ghost btn-sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next <ChevronRight size={14} />
          </button>
        </div>
      )}

      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-header">
          <span className="card-title">
            <Building2 size={15} style={{ color: "var(--primary)" }} />
            Premium by Company
          </span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className={`btn btn-sm ${premiumRangeMode === "current-year" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setQuickPremiumRange("current-year")}
            >
              Current Year
            </button>
            <button
              className={`btn btn-sm ${premiumRangeMode === "previous-year" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setQuickPremiumRange("previous-year")}
            >
              Previous Year
            </button>
            <button
              className={`btn btn-sm ${premiumRangeMode === "all-time" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setQuickPremiumRange("all-time")}
            >
              All Time
            </button>
            <button
              className={`btn btn-sm ${premiumRangeMode === "custom" ? "btn-primary" : "btn-ghost"}`}
              onClick={() => setPremiumRangeMode("custom")}
            >
              Custom
            </button>
          </div>
        </div>
        <div className="card-body">
          {premiumRangeMode !== "all-time" && (
            <div className="filter-bar" style={{ marginBottom: 14 }}>
              <input
                className="form-control"
                style={{ maxWidth: 180 }}
                type="date"
                aria-label="Premium start date"
                value={premiumRange.from}
                onChange={(e) => {
                  setPremiumRangeMode("custom");
                  setPremiumRange((range) => ({ ...range, from: e.target.value }));
                }}
              />
              <input
                className="form-control"
                style={{ maxWidth: 180 }}
                type="date"
                aria-label="Premium end date"
                value={premiumRange.to}
                onChange={(e) => {
                  setPremiumRangeMode("custom");
                  setPremiumRange((range) => ({ ...range, to: e.target.value }));
                }}
              />
            </div>
          )}
          {companySummaryQuery.isFetching && !companySummaryQuery.data ? (
            <div style={{ color: "var(--text-muted)", padding: "10px 0" }}>
              Loading company premium summary...
            </div>
          ) : companySummaryQuery.isError ? (
            <QueryError busy={companySummaryQuery.isFetching} retry={() => companySummaryQuery.refetch()}>
              Could not load company premiums.
            </QueryError>
          ) : companySummaryQuery.data?.rows.length === 0 ? (
            <div style={{ color: "var(--text-muted)", padding: "10px 0" }}>
              No premium found for this duration.
            </div>
          ) : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Policies</th>
                    <th>Total Premium</th>
                  </tr>
                </thead>
                <tbody>
                  {companySummaryQuery.data?.rows.map((row) => (
                    <tr key={row.companyId ?? "unassigned"}>
                      <td className="td-name">{row.companyName}</td>
                      <td>{row.policyCount}</td>
                      <td>{formatCurrency(row.totalPremium)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirm Modal */}
      {deleteConfirm && (
        <Dialog label="Delete policy" busy={mutation.isPending} close={() => setDeleteConfirm(null)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete policy?</h3>
            {selected && <p>{selected.customerName} · {selected.policyNumber}</p>}
            <p>
              This will permanently remove the customer record and all policy
              information, including payment history. This action cannot be undone.
            </p>
            <div className="confirm-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setDeleteConfirm(null)}
                disabled={mutation.isPending}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={() => handleDelete(deleteConfirm)}
                disabled={mutation.isPending}
              >
                {mutation.isPending ? "Deleting..." : "Delete Permanently"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          100% { transform: rotate(360deg); }
        }
      `,
        }}
      />
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { formatCurrency, formatDate, daysUntilExpiry } from "@/lib/utils";
import PolicyBadge from "@/components/PolicyBadge";
import StatusBadge from "@/components/StatusBadge";
import ExpiringPoliciesClient from "@/components/ExpiringPoliciesClient";
import DashboardCharts from "@/components/DashboardCharts";
import {
  Users,
  Car,
  Heart,
  Flame,
  Shield,
  User,
  Ship,
  Briefcase,
  AlertTriangle,
  Plane,
  Clock,
  TrendingUp,
  ArrowRight,
  Plus,
} from "lucide-react";
import { PageHeader, QueryError } from "@/components/Workspace";
import { expiryPreview } from "@/lib/policyView";
import { PolicyType } from "@/lib/types";

const typeConfig: Record<
  PolicyType,
  { label: string; icon: any; color: string; bg: string }
> = {
  motor:                 { label: "Motor",               icon: Car,       color: "#185FA5", bg: "#e9f2fc" },
  medical:               { label: "Medical",             icon: Heart,     color: "#3B6D11", bg: "#edf7e4" },
  fire:                  { label: "Fire",                icon: Flame,     color: "#BA7517", bg: "#fef4e0" },
  life:                  { label: "Life",                icon: Shield,    color: "#534AB7", bg: "#eeecfb" },
  "personal-accident":   { label: "Personal Accident",   icon: User,      color: "#a33b2d", bg: "#fcebe8" },
  marine:                { label: "Marine",              icon: Ship,      color: "#0a6c74", bg: "#e6f7f8" },
  "workman-compensation":{ label: "Workman Comp.",       icon: Briefcase, color: "#6b4f1d", bg: "#f8f0df" },
  travel:                { label: "Travel",              icon: Plane,     color: "#0891b2", bg: "#ecf7fa" },
};

async function fetchDashboardStats(range?: { from?: string; to?: string }) {
  const params = new URLSearchParams();
  if (range?.from) params.set("from", range.from);
  if (range?.to)   params.set("to", range.to);
  const query = params.toString();
  const res = await fetch(`/api/dashboard/stats${query ? `?${query}` : ""}`);
  if (!res.ok) throw new Error("Failed to fetch dashboard data");
  const data = await res.json();
  const serializedExpiring = (data.expiring || []).map((p: any) => ({
    _id:            p._id.toString(),
    customerName:   p.customerName,
    phone:          p.phone,
    policyNumber:   p.policyNumber,
    type:           p.type,
    endDate:        p.endDate,
    daysUntilExpiry: daysUntilExpiry(p.endDate),
  }));
  return { ...data, typeCountMap: data.typeCounts, expiring: serializedExpiring };
}

function Metric({ label, value, icon: Icon, children }: {
  label: string;
  value: string | number;
  icon: typeof Users;
  children?: React.ReactNode;
}) {
  return (
    <div className="stat-card portfolio-metric">
      <div className="stat-card-header">
        <span>{label}</span>
        <Icon size={17} aria-hidden />
      </div>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

export default function DashboardClient({ initialData }: { initialData: any }) {
  const currentYear = new Date().getFullYear();
  const [data,           setData]           = useState(initialData);
  const [premiumRangeMode, setPremiumRangeMode] = useState("current-year");
  const [premiumRange,   setPremiumRange]   = useState({
    from: `${currentYear}-01-01`,
    to:   `${currentYear}-12-31`,
  });
  const [isFetching,     setIsFetching]     = useState(false);
  const [dataUpdatedAt,  setDataUpdatedAt]  = useState<number | null>(null);
  const [analyticsData,  setAnalyticsData]  = useState<any>(null);

  const [analyticsFailed, setAnalyticsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState("");
  const [period, setPeriod] = useState(String(currentYear));
  const request = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/dashboard/analytics", { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then(setAnalyticsData)
      .catch(() => { if (!controller.signal.aborted) setAnalyticsFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  async function refetch(mode = premiumRangeMode, range = premiumRange) {
    const id = ++request.current;
    setFailure("");
    if (mode === "custom" && (!range.from || !range.to || range.from > range.to)) {
      setIsFetching(false);
      setFailure("Choose a valid start and end date.");
      return;
    }
    setIsFetching(true);
    try {
      const fresh = await fetchDashboardStats(mode === "all-time" ? undefined : range);
      if (id !== request.current) return;
      setData(fresh);
      setPeriod(mode === "all-time" ? "All time" : mode === "custom"
        ? `${formatDate(range.from)} – ${formatDate(range.to)}` : range.from.slice(0, 4));
      setDataUpdatedAt(Date.now());
    } catch {
      if (id === request.current) setFailure("Update failed. Showing the previous figures.");
    } finally {
      if (id === request.current) setIsFetching(false);
    }
  }

  function changePremiumRange(mode: string) {
    setPremiumRangeMode(mode);
    const year = mode === "previous-year" ? currentYear - 1 : currentYear;
    const range = mode.endsWith("-year")
      ? { from: `${year}-01-01`, to: `${year}-12-31` }
      : premiumRange;
    setPremiumRange(range);
    void refetch(mode, range);
  }

  const { total, typeCountMap, expiring, totalPremium, recent } = data;

  // Derive active count from analytics if available
  const activeCount   = analyticsData?.statusSummary?.active   ?? "—";

  return (
    <div className="workspace-dashboard">
      <PageHeader title="Dashboard" subtitle="Portfolio and upcoming renewals"
        busy={isFetching} updated={dataUpdatedAt} refresh={() => refetch()}>
        <Link href="/dashboard/customers/new" className="btn btn-primary">
          <Plus size={16} /> Add policy
        </Link>
      </PageHeader>
      {failure && <QueryError busy={isFetching} retry={() => refetch()}>{failure}</QueryError>}
      {analyticsFailed && (
        <QueryError busy={false} retry={() => { setAnalyticsFailed(false); setAttempt(n => n + 1); }}>
          Active count and charts unavailable.
        </QueryError>
      )}

      {/* ── Primary KPI Row (4 cards only) ── */}
      <div className="stat-grid kpi-grid" style={{ marginBottom: 24 }}>

        <Metric label="Total policies" value={total} icon={Users} />
        <Metric label="Active policies" value={activeCount} icon={Shield} />
        <Metric label="Expiring within 30 days" value={expiryPreview(expiring.length)} icon={AlertTriangle}>
          <Link className="metric-link" href="/dashboard/customers?filter=expiring">
            View all expiries <ArrowRight size={14} />
          </Link>
        </Metric>
        <Metric label={`Premium · ${period}`} value={formatCurrency(totalPremium)} icon={TrendingUp}>
          <select
            className="form-control"
            aria-label="Premium duration"
            value={premiumRangeMode}
            onChange={(e) => changePremiumRange(e.target.value)}
            style={{ padding: "5px 8px" }}
          >
            <option value="current-year">Current Year</option>
            <option value="previous-year">Previous Year</option>
            <option value="all-time">All Time</option>
            <option value="custom">Custom Range</option>
          </select>
          {premiumRangeMode === "custom" && (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, marginTop: 8 }}>
              <input
                type="date" className="form-control" aria-label="From date"
                value={premiumRange.from}
                onChange={(e) => setPremiumRange(r => ({ ...r, from: e.target.value }))}
                onBlur={() => refetch()}
              />
              <input
                type="date" className="form-control" aria-label="To date"
                value={premiumRange.to}
                onChange={(e) => setPremiumRange(r => ({ ...r, to: e.target.value }))}
                onBlur={() => refetch()}
              />
            </div>
          )}
        </Metric>
      </div>

      {/* ── Renewal queue: Expiring + Recently Added ── */}
      <div className="dashboard-row">
        <ExpiringPoliciesClient expiring={expiring} />

        {/* Recently Added */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <Clock size={15} style={{ color: "var(--primary)" }} />
              Recently Added
            </span>
            <Link href="/dashboard/customers" className="btn btn-sm btn-ghost">
              View all <ArrowRight size={13} />
            </Link>
          </div>
          <div className="card-body" style={{ padding: "12px 20px" }}>
            {recent?.length === 0 ? (
              <div className="empty-state" style={{ padding: "30px 10px" }}>
                <div style={{ marginBottom: 14 }}>
                  {/* Inline SVG illustration */}
                  <svg width="64" height="64" viewBox="0 0 64 64" fill="none" style={{ opacity: 0.35 }}>
                    <rect x="8" y="12" width="48" height="40" rx="4" stroke="var(--text-muted)" strokeWidth="2.5" fill="none"/>
                    <line x1="18" y1="24" x2="46" y2="24" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round"/>
                    <line x1="18" y1="32" x2="38" y2="32" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round"/>
                    <line x1="18" y1="40" x2="30" y2="40" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round"/>
                    <circle cx="48" cy="48" r="10" fill="var(--primary)" opacity="0.9"/>
                    <line x1="48" y1="44" x2="48" y2="52" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                    <line x1="44" y1="48" x2="52" y2="48" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                  </svg>
                </div>
                <h3>No policies yet</h3>
                <p>Add your first customer to get started.</p>
                <Link href="/dashboard/customers/new" className="btn btn-primary btn-sm" style={{ marginTop: 12 }}>
                  <Plus size={14} /> Add policy
                </Link>
              </div>
            ) : (
              recent?.map((p: any) => {
                const initials = ((p.customerName as string) || "?")
                  .split(" ")
                  .map((n: string) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <Link
                    key={p._id}
                    href={`/dashboard/customers/${p._id.toString()}`}
                    className="recent-item"
                    style={{ textDecoration: "none" }}
                  >
                    <div className="recent-avatar">{initials}</div>
                    <div className="recent-info" style={{ flex: 1, minWidth: 0 }}>
                      <div className="recent-name">{p.customerName}</div>
                      <div className="recent-meta" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                        <PolicyBadge type={p.type} />
                        <span>{formatDate(p.createdAt)}</span>
                      </div>
                    </div>
                    <ArrowRight size={14} style={{ color: "var(--text-light)", flexShrink: 0 }} />
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </div>
      {/* ── Policy Type Breakdown (compact table, replaces per-type cards) ── */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-header">
          <span className="card-title">Policy Type Breakdown</span>
        </div>
        <div className="card-body" style={{ padding: "8px 0" }}>
          <div className="type-breakdown-grid">
            {(Object.keys(typeConfig) as PolicyType[]).map((type) => {
              const cfg  = typeConfig[type];
              const Icon = cfg.icon;
              const count = typeCountMap?.[type] ?? 0;
              return (
                <Link
                  key={type}
                  href={`/dashboard/customers?type=${type}`}
                  className="type-breakdown-cell"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "12px 16px",
                    borderRight: "1px solid var(--border-light)",
                    borderBottom: "1px solid var(--border-light)",
                    textDecoration: "none",
                    transition: "background .15s",
                  }}
                >
                  <div style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: cfg.bg, color: cfg.color,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                  }}>
                    <Icon size={15} />
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text)", lineHeight: 1 }}>{count}</div>
                    <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>{cfg.label}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Analytics Charts ── */}
      {!analyticsFailed && <DashboardCharts analyticsData={analyticsData} />}

    </div>
  );
}

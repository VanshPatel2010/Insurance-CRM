"use client";
import CustomerPayments from "@/components/CustomerPayments";
import { Dialog, QueryError } from "@/components/Workspace";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { getCustomer, deleteCustomer, flattenCustomer } from "@/lib/storage";
import {
  getStatus,
  formatCurrency,
  formatDate,
  daysUntilExpiry,
} from "@/lib/utils";
import {
  commissionAmount,
  commissionBaseAmount,
  toMoneyNumber,
} from "@/lib/referralMath";
import { PolicyType } from "@/lib/types";
import PolicyBadge from "@/components/PolicyBadge";
import StatusBadge from "@/components/StatusBadge";
import {
  Pencil,
  Trash2,
  ArrowLeft,
  AlertTriangle,
  Phone,
  Mail,
  MapPin,
  Calendar,
  FileText,
  Users,
  Handshake,
} from "lucide-react";

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="detail-field">
      <div className="detail-field-label">{label}</div>
      <div className="detail-field-value">{value || "—"}</div>
    </div>
  );
}

function normalizeMotorPolicyType(value: unknown) {
  const policyType = String(value ?? "").trim().toLowerCase();
  if (!policyType) return "";
  if (
    policyType === "tp" ||
    policyType.includes("third party") ||
    policyType.includes("liability only")
  ) {
    return "TP";
  }
  if (
    policyType.includes("package") ||
    policyType.includes("comprehensive") ||
    policyType.includes("full")
  ) {
    return "PACKAGE";
  }
  return String(value ?? "");
}

export default function CustomerDetailPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [policy, setPolicy] = useState<Record<string, any> | null>(null);
  const [mounted, setMounted] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let current = true;
    setMounted(false);
    setPolicy(null);
    setLoadError("");
    getCustomer(id)
      .then(doc => { if (current) setPolicy(flattenCustomer(doc)); })
      .catch(() => { if (current) setLoadError("Could not load this policy."); })
      .finally(() => { if (current) setMounted(true); });
    return () => { current = false; };
  }, [id, attempt]);

  if (!mounted) {
    return (
      <div
        style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}
      >
        Loading…
      </div>
    );
  }

  if (!policy) {
    return (
      <div
        style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}
      >
        {loadError ? (
          <QueryError busy={false} retry={() => setAttempt(n => n + 1)}>{loadError}</QueryError>
        ) : (
          <div>Loading…</div>
        )}
        <div style={{ marginTop: 12 }}>
          <Link href="/dashboard/customers" className="btn btn-ghost btn-sm">
            Back to policies
          </Link>
        </div>
      </div>
    );
  }

  const status = getStatus(policy.endDate as string);
  const days = daysUntilExpiry(policy.endDate as string);
  const type = policy.type as PolicyType;
  const familyGroup =
    policy.familyGroupId && typeof policy.familyGroupId === "object"
      ? policy.familyGroupId
      : null;
  const company =
    policy.companyId && typeof policy.companyId === "object"
      ? policy.companyId
      : null;
  const referredBy =
    policy.referredById && typeof policy.referredById === "object"
      ? policy.referredById
      : null;
  const calculatedCommissionAmount = commissionAmount(policy);
  const calculatedCommissionBase = commissionBaseAmount(policy);
  // Policy-level net: commission minus what the agency paid on behalf
  // (positive = agency owes referral for this policy, negative = referral owes agency)
  const policyNet =
    calculatedCommissionAmount - toMoneyNumber(policy.premiumPaidByAgency);

  async function handleDelete() {
    setDeleteLoading(true);
    setDeleteError("");
    try {
      await deleteCustomer(id);
      router.push("/dashboard/customers");
    } catch (e: unknown) {
      setDeleteError(e instanceof Error ? e.message : "Delete failed");
      setDeleteLoading(false);
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div
          className="page-header-left"
          style={{ display: "flex", alignItems: "center", gap: 14 }}
        >
          <Link href="/dashboard/customers" className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} /> Back
          </Link>
          <div>
            <h1 style={{ display: "flex", flexWrap: "wrap", overflowWrap: "anywhere", alignItems: "center", gap: 10 }}>
              {policy.customerName}
              <PolicyBadge type={type} />
              <StatusBadge status={status} />
            </h1>
            <p>Policy #{policy.policyNumber} · Ends {formatDate(policy.endDate)}</p>
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Link
            href={`/dashboard/customers/new?id=${id}`}
            className="btn btn-outline"
          >
            <Pencil size={14} /> Edit
          </Link>
          <button
            className="btn btn-danger"
            disabled={policy.customerAccount?.balance > 0}
            title={policy.customerAccount?.balance > 0 ? "Settle the customer balance first" : "Delete policy"}
            onClick={() => setDeleteConfirm(true)}
          >
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </div>

      {/* Renewal Alert */}
      {status === "Expiring Soon" && (
        <div className="alert alert-warning">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <div>
            <strong>{days === 0 ? "Due today" : `Due in ${days} day${days === 1 ? "" : "s"}`}</strong>
            {" · "}{formatDate(policy.endDate)}. Contact the customer about renewal.
          </div>
        </div>
      )}
      {status === "Expired" && (
        <div className="alert alert-danger">
          <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          <div>
            <strong>Policy Expired:</strong> This policy expired on{" "}
            {formatDate(policy.endDate)}. Check for replacement coverage before following up.
          </div>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <CustomerPayments key={id} id={id} initial={policy.customerAccount}
          onSaved={customerAccount => setPolicy(current => current && { ...current, customerAccount })} />
        {/* Customer Info Card */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Customer information</span>
          </div>
          <div className="card-body">
            <div className="detail-grid">
              <Field label="Full Name" value={policy.customerName} />
              <div className="detail-field">
                <div className="detail-field-label">Phone</div>
                <div
                  className="detail-field-value"
                  style={{ display: "flex", flexDirection: "column", gap: 4 }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Phone size={13} style={{ color: "var(--primary)" }} />{" "}
                    {policy.phone}
                  </span>
                  {Array.isArray(policy.additionalPhones) &&
                    policy.additionalPhones.map((extraPhone, idx) => (
                      <span
                        key={`${extraPhone}-${idx}`}
                        style={{ display: "flex", alignItems: "center", gap: 6 }}
                      >
                        <Phone size={13} style={{ color: "var(--primary)" }} />{" "}
                        {extraPhone}
                      </span>
                    ))}
                </div>
              </div>
              <div className="detail-field">
                <div className="detail-field-label">Email</div>
                <div
                  className="detail-field-value"
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <Mail size={13} style={{ color: "var(--primary)" }} />{" "}
                  {policy.email || "—"}
                </div>
              </div>
              <div className="detail-field" style={{ gridColumn: "1 / -1" }}>
                <div className="detail-field-label">Address</div>
                <div
                  className="detail-field-value"
                  style={{ display: "flex", alignItems: "flex-start", gap: 6 }}
                >
                  <MapPin
                    size={13}
                    style={{ color: "var(--primary)", marginTop: 3 }}
                  />{" "}
                  {policy.address || "—"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Type-specific Card */}
        {policy.type === "motor" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--motor)" }}>
                🚗 Vehicle Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Vehicle Make" value={policy.vehicleMake} />
                <Field label="Vehicle Model" value={policy.vehicleModel} />
                <Field label="Vehicle Year" value={policy.vehicleYear} />
                <Field
                  label="Registration Number"
                  value={policy.registrationNumber}
                />
                <Field label="Engine CC" value={policy.engineCC} />
                <Field
                  label="Policy Type"
                  value={
                    normalizeMotorPolicyType(policy.policyType) === "PACKAGE"
                      ? "Package"
                      : normalizeMotorPolicyType(policy.policyType)
                  }
                />
                {normalizeMotorPolicyType(policy.policyType) === "PACKAGE" && (
                  <>
                    <Field
                      label="TP Premium Without GST"
                      value={formatCurrency(policy.thirdPartyPremium)}
                    />
                    <Field
                      label="OD Premium With Discount, Without GST"
                      value={formatCurrency(policy.ownDamagePremium)}
                    />
                    <Field
                      label="Final Premium With GST"
                      value={formatCurrency(policy.premiumAmount)}
                    />
                  </>
                )}
                <Field label="Fuel Type" value={policy.fuelType} />
                {normalizeMotorPolicyType(policy.policyType) === "PACKAGE" && (
                  <>
                    <Field
                      label="IDV Value"
                      value={formatCurrency(policy.idvValue)}
                    />
                    <Field
                      label="NCB %"
                      value={policy.ncbPercent ? `${policy.ncbPercent}%` : "—"}
                    />
                    <Field label="Add-ons" value={policy.addOns} />
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {policy.type === "medical" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--medical)" }}>
                🏥 Health Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field
                  label="Date of Birth"
                  value={formatDate(policy.dateOfBirth)}
                />
                <Field label="Age" value={policy.age} />
                <Field label="Gender" value={policy.gender} />
                <Field label="Blood Group" value={policy.bloodGroup} />
                <Field label="Smoker" value={policy.smoker} />
                <Field
                  label="Pre-existing Conditions"
                  value={policy.preExistingConditions || "None"}
                />
                <Field label="Members Covered" value={policy.numberOfMembers} />
                <Field
                  label="Cashless Network"
                  value={policy.cashlessHospitalNetwork}
                />
              </div>
              {Array.isArray(policy.members) && policy.members.length > 0 && (
                <div style={{ marginTop: 20 }}>
                  <div
                    className="form-section-title"
                    style={{ fontSize: 12, marginBottom: 10 }}
                  >
                    Members
                  </div>
                  <div
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    {policy.members.map(
                      (m: { name?: string; age?: string }, i: number) => (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            gap: 12,
                            padding: "8px 12px",
                            background: "var(--bg)",
                            borderRadius: "var(--radius-sm)",
                            fontSize: 13.5,
                          }}
                        >
                          <span
                            style={{
                              fontWeight: 700,
                              color: "var(--text-muted)",
                              minWidth: 28,
                            }}
                          >
                            #{i + 1}
                          </span>
                          <span style={{ fontWeight: 600 }}>
                            {m.name || "—"}
                          </span>
                          <span style={{ color: "var(--text-muted)" }}>
                            Age: {m.age || "—"}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {policy.type === "fire" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--fire)" }}>
                🏠 Property Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Property Type" value={policy.propertyType} />
                <Field
                  label="Construction Type"
                  value={policy.constructionType}
                />
                <Field
                  label="Built-up Area"
                  value={`${policy.builtUpArea} sq ft`}
                />
                <Field
                  label="Property Value"
                  value={formatCurrency(policy.propertyValue)}
                />
                <Field
                  label="Stock Value"
                  value={formatCurrency(policy.stockValue)}
                />
                <Field label="Risk Location" value={policy.riskLocation} />
                <div className="detail-field" style={{ gridColumn: "1 / -1" }}>
                  <div className="detail-field-label">Property Address</div>
                  <div className="detail-field-value">
                    {policy.propertyAddress || "—"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {policy.type === "life" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--life)" }}>
                💼 Life Policy Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field
                  label="Date of Birth"
                  value={formatDate(policy.dateOfBirth)}
                />
                <Field label="Age" value={policy.age} />
                <Field label="Gender" value={policy.gender} />
                <Field label="Occupation" value={policy.occupation} />
                <Field
                  label="Annual Income"
                  value={formatCurrency(policy.annualIncome)}
                />
                <Field label="Smoker" value={policy.smoker} />
                <Field label="Nominee Name" value={policy.nomineeName} />
                <Field
                  label="Nominee Relation"
                  value={policy.nomineeRelation}
                />
                <Field label="Policy Type" value={policy.lifePolicyType} />
                <Field
                  label="Sum Assured"
                  value={formatCurrency(policy.sumAssured)}
                />
                <Field
                  label="Premium Frequency"
                  value={policy.premiumFrequency}
                />
                <Field
                  label="Policy Term"
                  value={`${policy.policyTerm} years`}
                />
                <Field
                  label="Maturity Date"
                  value={formatDate(policy.maturityDate)}
                />
              </div>
            </div>
          </div>
        )}

        {policy.type === "personal-accident" && (
          <div className="card">
            <div className="card-header">
              <span
                className="card-title"
                style={{ color: "var(--personal-accident)" }}
              >
                🛡️ Personal Accident Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Occupation" value={policy.occupation} />
                <Field label="Coverage Type" value={policy.coverageType} />
                <Field
                  label="Disability Cover"
                  value={policy.disabilityCover}
                />
                <Field label="Risk Class" value={policy.riskClass} />
                <Field label="Nominee Name" value={policy.nomineeName} />
                <Field
                  label="Nominee Relation"
                  value={policy.nomineeRelation}
                />
              </div>
            </div>
          </div>
        )}

        {policy.type === "marine" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--marine)" }}>
                🚢 Marine Insurance Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field
                  label="Insurance Type"
                  value={policy.marineInsuranceType}
                />
                <Field label="Cargo Type" value={policy.cargoType} />
                <Field label="Voyage From" value={policy.voyageFrom} />
                <Field label="Voyage To" value={policy.voyageTo} />
                <Field label="Transit Mode" value={policy.transitMode} />
                <Field
                  label="Vessel / Carrier Name"
                  value={policy.vesselName}
                />
              </div>
            </div>
          </div>
        )}

        {policy.type === "workman-compensation" && (
          <div className="card">
            <div className="card-header">
              <span
                className="card-title"
                style={{ color: "var(--workman-compensation)" }}
              >
                👷 Workman Compensation Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Employee Count" value={policy.employeeCount} />
                <Field label="Industry Type" value={policy.industryType} />
                <Field
                  label="Total Wages"
                  value={formatCurrency(policy.totalWages)}
                />
                <Field label="Risk Category" value={policy.riskCategory} />
                <Field
                  label="Coverage Location"
                  value={policy.coverageLocation}
                />
                <Field
                  label="Employer Liability Limit"
                  value={formatCurrency(policy.employerLiabilityLimit)}
                />
              </div>
            </div>
          </div>
        )}

        {policy.type === "travel" && (
          <div className="card">
            <div className="card-header">
              <span className="card-title" style={{ color: "var(--travel)" }}>
                ✈️ Travel Insurance Details
              </span>
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Trip Type" value={policy.tripType} />
                <Field label="Visa Type" value={policy.visaType} />
                <Field
                  label="Trip Dates"
                  value={`${formatDate(policy.tripStartDate)} to ${formatDate(policy.tripEndDate)}`}
                />
                <Field
                  label="Destinations"
                  value={policy.destination?.join?.(", ")}
                />
                <Field label="Coverage Type" value={policy.coverageType} />
                <Field
                  label="Coverage Amount"
                  value={formatCurrency(policy.coverageAmount)}
                />
                <Field
                  label="Activities Covered"
                  value={policy.activitiesCovered?.join?.(", ")}
                />
                <Field
                  label="Pre-Existing Conditions"
                  value={policy.preExistingConditions || "None"}
                />
              </div>
              {Array.isArray(policy.travelers) &&
                policy.travelers.length > 0 && (
                  <div style={{ marginTop: 20 }}>
                    <div
                      className="form-section-title"
                      style={{ fontSize: 12, marginBottom: 10 }}
                    >
                      Travelers ({policy.numberOfTravelers})
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      {policy.travelers.map((t: any, i: number) => (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            gap: 12,
                            padding: "8px 12px",
                            background: "var(--bg)",
                            borderRadius: "var(--radius-sm)",
                            fontSize: 13.5,
                          }}
                        >
                          <span
                            style={{
                              fontWeight: 700,
                              color: "var(--text-muted)",
                              minWidth: 28,
                            }}
                          >
                            #{i + 1}
                          </span>
                          <span style={{ fontWeight: 600 }}>
                            {t.name || "—"}
                          </span>
                          <span style={{ color: "var(--text-muted)" }}>
                            Age: {t.age || "—"}
                          </span>
                          <span
                            style={{
                              color: "var(--text-muted)",
                              marginLeft: "auto",
                            }}
                          >
                            {t.relationship || "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Policy Info Card */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">
              <FileText size={15} style={{ color: "var(--primary)" }} /> Policy
              Information
            </span>
          </div>
          <div className="card-body">
            <div className="detail-grid">
              <Field label="Policy Number" value={policy.policyNumber} />
              <Field label="Insurance Company" value={company?.name} />
              <Field
                label="Sum Insured"
                value={formatCurrency(policy.sumInsured)}
              />
              <Field
                label="Premium With GST"
                value={formatCurrency(policy.premiumAmount)}
              />
              <Field
                label="Premium Without GST"
                value={formatCurrency(policy.premiumWithoutGst ?? policy.premiumAmount)}
              />
              <div className="detail-field">
                <div className="detail-field-label">Start Date</div>
                <div
                  className="detail-field-value"
                  style={{ display: "flex", alignItems: "center", gap: 6 }}
                >
                  <Calendar size={13} style={{ color: "var(--primary)" }} />{" "}
                  {formatDate(policy.startDate)}
                </div>
              </div>
              <div className="detail-field">
                <div className="detail-field-label">End Date</div>
                <div
                  className="detail-field-value"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    color:
                      status === "Expired"
                        ? "var(--status-expired)"
                        : status === "Expiring Soon"
                          ? "var(--status-expiring)"
                          : "inherit",
                  }}
                >
                  <Calendar size={13} /> {formatDate(policy.endDate)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {(familyGroup || policy.familyMemberName || policy.familyRelationship) && (
          <div className="card">
            <div className="card-header">
              <span className="card-title">
                <Users size={15} style={{ color: "var(--primary)" }} /> Family Group
              </span>
              {familyGroup?._id && (
                <Link
                  href={`/dashboard/families/${familyGroup._id}`}
                  className="btn btn-outline btn-sm"
                >
                  View Family
                </Link>
              )}
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Family Name" value={familyGroup?.familyName} />
                <Field label="Family phone" value={familyGroup?.primaryPhone} />
                <Field
                  label="Primary Policyholder"
                  value={familyGroup?.primaryPolicyholderName}
                />
                <Field
                  label="Member Name"
                  value={policy.familyMemberName || policy.customerName}
                />
                <Field label="Relationship" value={policy.familyRelationship} />
              </div>
            </div>
          </div>
        )}

        {(referredBy || policy.commissionValue) && (
          <div className="card">
            <div className="card-header">
              <span className="card-title">
                <Handshake size={15} style={{ color: "var(--primary)" }} /> Referral &amp; Commission
              </span>
              {referredBy?._id && (
                <Link
                  href={`/dashboard/referrals/${referredBy._id}`}
                  className="btn btn-outline btn-sm"
                >
                  View Referral
                </Link>
              )}
            </div>
            <div className="card-body">
              <div className="detail-grid">
                <Field label="Referred By" value={referredBy?.name} />
                <Field label="Agent Code" value={policy.referralAgentCode} />
                <Field
                  label="Commission Basis"
                  value={
                    policy.commissionType === "flat"
                      ? "Flat amount"
                      : `${policy.commissionValue || 0}%`
                  }
                />
                <Field
                  label="Commission Base"
                  value={formatCurrency(calculatedCommissionBase)}
                />
                <Field
                  label="Commission Amount"
                  value={formatCurrency(calculatedCommissionAmount)}
                />
                <Field
                  label="Premium Paid By Agency"
                  value={formatCurrency(policy.premiumPaidByAgency)}
                />
                <Field
                  label="Policy Net"
                  value={formatCurrency(policyNet)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Meta */}
        <div
          style={{
            fontSize: 12,
            color: "var(--text-muted)",
            textAlign: "right",
          }}
        >
          Added on {formatDate(policy.createdAt)} · Last updated{" "}
          {formatDate(policy.updatedAt)}
        </div>
      </div>

      {/* Delete Confirm Modal */}
      {deleteConfirm && (
        <Dialog label="Delete policy" busy={deleteLoading} close={() => setDeleteConfirm(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete policy {policy.policyNumber} for {policy.customerName}?</h3>
            <p>
              This will permanently remove this customer, policy and customer payment history.
              This action cannot be undone.
            </p>
            {deleteError && (
              <p style={{ color: "var(--status-expired)", fontSize: 13 }}>
                {deleteError}
              </p>
            )}
            <div className="confirm-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setDeleteConfirm(false)}
                disabled={deleteLoading}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                style={{ background: "var(--status-expired)" }}
                onClick={handleDelete}
                disabled={deleteLoading}
              >
                <Trash2 size={14} /> {deleteLoading ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

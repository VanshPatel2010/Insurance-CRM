"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formatDate } from "@/lib/utils";
import {
  type Account, type Kind, emptyAccount, lastPayment, money, paymentLabels, paymentModes, postPayment, reconcileAccount, todayIndia, toPaise,
} from "@/lib/customerPayments";

export function paymentDraft() {
  const date = todayIndia();
  return { amount: "", date, due: date, note: "", mode: "", reference: "" };
}
type Draft = ReturnType<typeof paymentDraft>;

export function PaymentFields({ draft, change, kind, balance }: {
  draft: Draft;
  change: (next: Draft) => void;
  kind: Kind;
  balance: number;
}) {
  const settled = kind === "receipt" && toPaise(draft.amount) === balance;
  const monetary = kind === "advance" || kind === "receipt";
  return (
    <div className="form-grid payment-fields">
      {monetary && (
        <label className="form-group">
          <span className="form-label">{paymentLabels[kind]} (₹)</span>
          <input className="form-control" inputMode="decimal" placeholder="0.00" required
            value={draft.amount} onChange={e => change({ ...draft, amount: e.target.value })} />
        </label>
      )}
      {monetary && (
        <label className="form-group">
          <span className="form-label">Payment date</span>
          <input className="form-control" type="date" required max={todayIndia()} value={draft.date}
            onChange={e => change({ ...draft, date: e.target.value, due: draft.due < e.target.value ? e.target.value : draft.due })} />
        </label>
      )}
      {monetary && <>
        <label className="form-group">
          <span className="form-label">Payment method</span>
          <select className="form-control" value={draft.mode} onChange={e => change({ ...draft, mode: e.target.value })}>
            <option value="">Unspecified</option>
            {paymentModes.map(method => <option key={method}>{method}</option>)}
          </select>
        </label>
        <label className="form-group">
          <span className="form-label">Transaction reference</span>
          <input className="form-control" maxLength={200} value={draft.reference}
            onChange={e => change({ ...draft, reference: e.target.value })} />
        </label>
      </>}
      {!settled && (
        <label className="form-group">
          <span className="form-label">Next follow-up</span>
          <input className="form-control" type="date" min={draft.date} required value={draft.due}
            onChange={e => change({ ...draft, due: e.target.value })} />
        </label>
      )}
      <label className="form-group">
        <span className="form-label">{kind === "reverse" ? "Correction reason" : "Note"}</span>
        <input className="form-control" maxLength={500} required={kind === "reverse"} value={draft.note}
          onChange={e => change({ ...draft, note: e.target.value })} />
      </label>
    </div>
  );
}

export default function CustomerPayments({ id, initial, onSaved }: {
  id: string; initial?: Account; onSaved: (account: Account) => void;
}) {
  const account = initial ?? emptyAccount;
  useEffect(() => {
    if (window.location.hash === "#payments") document.getElementById("payments")?.scrollIntoView();
  }, [id]);
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind | null>(null);
  const [draft, setDraft] = useState(paymentDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [request, setRequest] = useState({ clientRequestId: "", revision: 0 });
  const totals = reconcileAccount(account);
  if (!totals) return (
    <section id="payments" className="card card-body" role="alert">
      Payment history and balance disagree. Contact an administrator before recording another payment.
    </section>
  );
  const last = lastPayment(account.entries);
  const { advanced, received } = totals;

  function open(action: Kind | null) {
    const next = paymentDraft();
    if (account.due > next.date) next.due = account.due;
    if (action) setRequest({ clientRequestId: crypto.randomUUID(), revision: account.revision });
    setDraft(next);
    setKind(action);
    setError("");
    setNotice("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !kind) return;
    setError("");
    setBusy(true);
    try {
      const input = { ...draft, kind, ...request };
      postPayment(account, input);
      const response = await fetch(`/api/customers/${id}/payments`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not record payment.");
      onSaved(data);
      open(null);
      setNotice("Saved to payment history.");
      void client.invalidateQueries({ queryKey: ["customers"] });
    } catch (err) {
      setError(err instanceof TypeError || err instanceof SyntaxError
        ? "Save could not be confirmed. Reload and check payment history."
        : (err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <section className="card customer-payments" id="payments">
      <div className="card-header">
        <h2 className="card-title">Customer payments</h2>
        {account.balance > 0 && <span className="badge badge-expiring">
          {account.due < todayIndia() ? "Overdue" : account.due === todayIndia() ? "Due today" : "Follow up"} · {formatDate(account.due)}
        </span>}
      </div>
      <div className="card-body">
        <p className="form-hint">Track premiums paid by the agency for this customer. Record the same amount only once, either here or against a referral.</p>
        <div className="payment-totals">
          <span>Agency paid<strong>{money(advanced)}</strong></span>
          <span>Received<strong>{money(received)}</strong></span>
          <span>Outstanding<strong>{money(account.balance)}</strong></span>
        </div>
        <div role="status">{notice}</div>
        {!kind ? (
          <div className="payment-actions">
            <button className="btn btn-primary" onClick={() => open("advance")}>Record agency payment</button>
            {account.balance > 0 && <>
              <button className="btn btn-outline" onClick={() => open("receipt")}>Record repayment</button>
              <button className="btn btn-ghost" onClick={() => open("followUp")}>Update follow-up</button>
            </>}
            {last >= 0 && <button className="btn btn-ghost" onClick={() => open("reverse")}>Correct last payment</button>}
          </div>
        ) : (
          <form onSubmit={save}>
            <fieldset disabled={busy}>
              {kind === "reverse" && <p>Reverse entry #{last + 1} · {paymentLabels[account.entries[last].kind]} {money(Math.abs(account.entries[last].paise))}. The original stays in history.</p>}
              <PaymentFields kind={kind} draft={draft} change={setDraft} balance={account.balance} />
              {error && <p role="alert" className="form-error">{error}</p>}
              <div className="payment-actions">
                <button className="btn btn-primary" type="submit">{busy ? "Saving…" : kind === "reverse" ? "Confirm reversal" : "Save entry"}</button>
                <button type="button" className="btn btn-ghost" onClick={() => open(null)}>Cancel</button>
              </div>
            </fieldset>
          </form>
        )}
        {account.entries.length > 0 && <details>
          <summary>Payment history ({account.entries.length})</summary>
          {[...account.entries].reverse().map((entry, index) => (
            <div className="payment-history" key={account.entries.length - index}>
              <strong>#{account.entries.length - index} · {paymentLabels[entry.kind]}
                {entry.reverses !== undefined && ` of #${entry.reverses + 1}`}
                {entry.paise !== 0 && ` · ${money(Math.abs(entry.paise))}`}</strong>
              <span>{formatDate(entry.date)}{entry.due && ` · Follow up ${formatDate(entry.due)}`}</span>
              {(entry.mode || entry.reference) && <span>{[entry.mode, entry.reference].filter(Boolean).join(" · ")}</span>}
              {entry.note && <p>{entry.note}</p>}
            </div>
          ))}
        </details>}
      </div>
    </section>
  );
}

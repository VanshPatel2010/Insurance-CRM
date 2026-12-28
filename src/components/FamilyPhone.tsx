"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { familyPhone } from "@/lib/familyPhone";

export default function FamilyPhone({ id, value }: { id: string; value?: string }) {
  const [phone, setPhone] = useState(value || "");
  const [draft, setDraft] = useState(phone);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const client = useQueryClient();
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const primaryPhone = familyPhone(draft);
    if (primaryPhone === null) return setError("Use 6–15 digits with an optional + prefix.");
    setBusy(true);
    try {
      const response = await fetch(`/api/family-groups/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ primaryPhone }),
      });
      if (!response.ok) throw new Error();
      setPhone(primaryPhone);
      setEditing(false);
      for (const key of ["family-groups", "customers"]) void client.invalidateQueries({ queryKey: [key] });
    } catch { setError("Could not update the family phone. Try again."); }
    finally { setBusy(false); }
  }
  return editing ? (
    <form className="payment-actions" onSubmit={save}>
      <input type="tel" className="form-control" aria-label="Family phone" placeholder="Family phone" value={draft}
        onChange={e => setDraft(e.target.value)} disabled={busy} />
      <button disabled={busy} className="btn btn-primary">{draft.trim() ? "Save phone" : "Remove phone"}</button>
      <button disabled={busy} type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Cancel</button>
      {error && <span role="alert" className="form-error">{error}</span>}
    </form>
  ) : (
    <div className="payment-actions">
      {phone && <a href={`tel:${phone}`}>Family phone · {phone}</a>}
      <button className="btn btn-outline btn-sm" onClick={() => { setDraft(phone); setEditing(true); setError(""); }}>
        {phone ? "Edit family phone" : "Add family phone"}
      </button>
    </div>
  );
}

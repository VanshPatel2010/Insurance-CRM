"use client";
import { useState } from "react";
import { maxExportRows } from "@/lib/reportLimits";
import { Download } from "lucide-react";
import { Dialog } from "@/components/Workspace";
import { todayIndia } from "@/lib/businessDates";

export default function PolicyDownload({ filters }: { filters: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState("pdf");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = todayIndia();
  async function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams({ ...filters, format });
    new FormData(event.currentTarget).forEach((value, key) => params.set(key, String(value)));
    const from = params.get("from")!, to = params.get("to")!;
    if (from > to) return setError("The end date must be on or after the start date.");
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/customers?" + params, { cache: "no-store" });
      if (res.status === 204) return setError("No policies match these dates and filters.");
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        return setError(body?.error || "Download failed. Please try again.");
      }
      const mime = format === "pdf" ? "application/pdf" : "text/csv";
      if (!res.headers.get("content-type")?.startsWith(mime)) throw new Error();
      const blob = await res.blob();
      if (format === "csv" && !(await blob.slice(0, 512).text()).split("\n")[1]) return setError("No policies match these dates and filters.");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `policies-${params.get("dateField")}-${from}-${to}.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setOpen(false);
    } catch {
      setError("Download failed. Check your connection and try again.");
    } finally { setBusy(false); }
  }
  return <>
    <button className="btn btn-outline" onClick={() => { setError(""); setOpen(true); }}>
      <Download size={16} /> Download
    </button>
    {open && <Dialog label="Download policies" busy={busy} close={() => setOpen(false)}>
      <form className="policy-export" onSubmit={download}>
        <h2 className="card-title">Download policies</h2>
        <p className="form-hint">Includes both dates in India time. Up to {maxExportRows[format as keyof typeof maxExportRows].toLocaleString("en-IN")} matching policies. Contains customer phone numbers.</p>
        <label className="form-group">File format
          <select className="form-control" value={format} disabled={busy} onChange={e => setFormat(e.target.value)}>
            <option value="pdf">PDF · Print or share</option>
            <option value="csv">CSV · Spreadsheet</option>
          </select>
        </label>
        <label className="form-group">Date to use
          <select name="dateField" className="form-control">
            <option value="createdAt">Date added</option>
            <option value="startDate">Policy start</option>
            <option value="endDate">Policy expiry</option>
          </select>
        </label>
        <div className="export-dates">
          <label className="form-group">From<input className="form-control" name="from" type="date" required defaultValue={today.slice(0, 8) + "01"} /></label>
          <label className="form-group">To<input className="form-control" name="to" type="date" required defaultValue={today} /></label>
        </div>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? "Preparing…" : `Download ${format.toUpperCase()}`}</button>
        </div>
      </form>
    </Dialog>}
  </>;
}

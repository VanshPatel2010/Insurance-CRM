"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

export function PageHeader({ title, subtitle, busy, updated, refresh, children }: {
  title: string;
  subtitle: string;
  busy: boolean;
  updated: number | null;
  refresh: () => void;
  children: ReactNode;
}) {
  return (
    <div className="page-header workspace-header">
      <div className="page-header-left">
        <h1>{title}</h1>
        <p role="status">{subtitle}</p>
      </div>
      <div className="workspace-actions">
        <span suppressHydrationWarning>
          {busy ? "Updating…" : updated ? `Updated ${formatDistanceToNow(updated, { addSuffix: true })}` : ""}
        </span>
        <button type="button" className="btn btn-outline" disabled={busy}
          aria-label={`Refresh ${title}`} onClick={refresh}>
          <RefreshCw size={16} aria-hidden />
        </button>
        {children}
      </div>
    </div>
  );
}

export function QueryError({ children, retry, busy }: {
  children: ReactNode;
  retry: () => void;
  busy: boolean;
}) {
  return (
    <div role="alert" className="alert alert-danger workspace-error">
      <span>{children}</span>
      <button className="btn btn-outline" disabled={busy} onClick={retry}>Retry</button>
    </div>
  );
}

export function Dialog({ label, close, busy, children }: {
  label: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={label} className="workspace-dialog"
      onCancel={event => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && !busy) close();
      }}>
      {children}
    </dialog>
  );
}

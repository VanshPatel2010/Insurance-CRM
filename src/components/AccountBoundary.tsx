"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { createAccountCache } from "@/lib/accountCache";
import { QueryClientProvider } from "@tanstack/react-query";

export function AccountBoundary({ agentId, children }: { agentId: string; children: ReactNode }) {
  return <Account key={agentId} agentId={agentId}>{children}</Account>;
}

function Account({ agentId, children }: { agentId: string; children: ReactNode }) {
  const { data, status } = useSession();
  const [client] = useState(createAccountCache);
  const matches = status === "authenticated" && data?.user?.id === agentId;
  useEffect(() => {
    if (!matches && status !== "loading") {
      client.clear();
      window.location.replace(status === "unauthenticated" ? "/login" : "/dashboard");
    }
  }, [client, matches, status]);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      client.clear();
    };
  }, [client]);
  if (!matches) return <p role="status">Checking session…</p>;
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

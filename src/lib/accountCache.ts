import { QueryClient } from "@tanstack/react-query";

// A new client per mounted account also isolates mutations and optimistic rollbacks.
export function createAccountCache() {
  return new QueryClient({
    defaultOptions: { queries: { retry: 1, gcTime: 300000, refetchOnWindowFocus: true } },
  });
}

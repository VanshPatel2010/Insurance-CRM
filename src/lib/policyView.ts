// Both dashboard queries return at most ten upcoming records.
export function expiryPreview(count: number) {
  return count >= 10 ? `${count}+` : String(count);
}

export function isCurrentSection(path: string, href: string) {
  if (path === href) return true;
  if (href === "/dashboard" || path === "/dashboard/customers/new") return false;
  return path.startsWith(href + "/");
}

const types = ["motor", "medical", "fire", "life", "personal-accident", "marine", "workman-compensation", "travel"] as const;
export function policyFilter(value: string | null) {
  return types.find(type => type === value) ?? "all";
}

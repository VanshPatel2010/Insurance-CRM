// Shared by the admin API and the server-to-client page boundary.
export const agentFields = [
  "_id", "name", "email", "agencyName", "phone", "licenseNumber", "isAdmin",
  "subscriptionStatus", "subscriptionTier", "subscriptionStartDate", "subscriptionEndDate", "createdAt",
] as const;

export function agentView(agent: Record<string, any>) {
  return Object.fromEntries(agentFields.map(key => {
    const value = agent[key];
    return [key, key === "_id" ? String(value) : value instanceof Date ? value.toISOString() : value];
  })) as Record<typeof agentFields[number], any>;
}

import type { UserNavigationState } from "../navigation/navigation-types";

export function canUseOfficeAssistant(user: UserNavigationState) {
  const enabled = process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED === "true";
  return enabled && Boolean(user.activeCompany) && user.enabledFeatures.includes("ai_diagnostics")
    && ["company_admin", "administrator"].includes(user.role ?? "")
    && user.branchAccess?.operationsScope === "company" && user.branchAccess?.financeScope === "company";
}

import "server-only";
import type { AuthenticatedUserContext } from "@/lib/auth/require-permission";
import { canManageCompany } from "@/lib/platform/core";
import { bankScopeAllowed } from "@/lib/finance/worklist";
// Bank records are company-wide, not branch-tagged. Never give depot-only roles
// company-wide bank statements via a service-role query.
export function canReadCompanyBank(auth:AuthenticatedUserContext){return bankScopeAllowed(auth.financeScope,auth.accessibleFinanceBranchIds)&&(canManageCompany(auth)||auth.permissions.includes("finance.manage")||auth.permissions.includes("finance.reports"));}
export function canManageCompanyBank(auth:AuthenticatedUserContext){return canReadCompanyBank(auth)&&(canManageCompany(auth)||auth.permissions.includes("finance.manage"));}

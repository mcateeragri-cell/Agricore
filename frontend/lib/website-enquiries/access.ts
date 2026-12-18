import type { AuthenticatedUserContext } from "@/lib/auth/require-permission";

type EnquiryPermissionContext = Pick<AuthenticatedUserContext, "platformRole" | "permissions"> & {
  role: AuthenticatedUserContext["role"] | null;
};

export function canViewWebsiteEnquiries(auth: EnquiryPermissionContext) {
  if (auth.role === "technician" || auth.role === "apprentice") return false;
  if (
    auth.platformRole === "super_admin" ||
    auth.platformRole === "platform_admin" ||
    auth.role === "company_admin" ||
    auth.role === "administrator" ||
    auth.role === "service_manager" ||
    auth.role === "office"
  ) {
    return true;
  }

  return (
    auth.permissions.includes("jobs.view_all") ||
    auth.permissions.includes("jobs.edit") ||
    auth.permissions.includes("jobs.assign")
  );
}

// null = company-wide, [] = no permitted branch. Never treat [] as unrestricted.
export function websiteEnquiryBranchScope(auth: Pick<AuthenticatedUserContext,
  "activeBranchId" | "operationsScope" | "accessibleOperationalBranchIds">): string[] | null {
  if (auth.operationsScope === "own_jobs") return [];
  if (auth.activeBranchId) {
    return auth.operationsScope === "company" || auth.accessibleOperationalBranchIds.includes(auth.activeBranchId)
      ? [auth.activeBranchId] : [];
  }
  return auth.operationsScope === "company" ? null : auth.accessibleOperationalBranchIds;
}

export function canAccessWebsiteEnquiryBranch(auth: Parameters<typeof websiteEnquiryBranchScope>[0], branchId: string | null) {
  const branches = websiteEnquiryBranchScope(auth);
  return branches === null || (branchId !== null && branches.includes(branchId));
}

export function canManageWebsiteIntegrations(auth: AuthenticatedUserContext) {
  return (
    auth.platformRole === "super_admin" ||
    auth.platformRole === "platform_admin" ||
    auth.role === "company_admin" ||
    auth.role === "administrator" ||
    auth.permissions.includes("settings.manage")
  );
}

import { mayUseConnect } from "@/lib/connect/private-access";
import type { AuthenticatedUserContext } from "@/lib/auth/require-permission";
import { canViewWebsiteEnquiries, canAccessWebsiteEnquiryBranch } from "@/lib/website-enquiries/access";
export function canSeeNotification(auth: AuthenticatedUserContext, category: string) {
  if (category.startsWith("connect_")) return mayUseConnect(auth) && auth.operationsScope === "company";
  if (category === "customer_request") return auth.operationsScope === "company" && auth.permissions.includes("jobs.edit");
  if (category === "quote_response") return auth.permissions.includes("quotes.manage");
  if (category === "website_enquiry") return canViewWebsiteEnquiries(auth);
  return auth.permissions.includes("machines.edit") || auth.permissions.includes("settings.manage");
}
export function allowedBranch(auth: AuthenticatedUserContext, branchId: string | null, category?: string) {
  if (category === "website_enquiry") return canAccessWebsiteEnquiryBranch(auth, branchId);
  if (!branchId) return true;
  if (auth.activeBranchId) return auth.activeBranchId === branchId;
  if (auth.operationsScope === "company") return true;
  return auth.accessibleOperationalBranchIds.includes(branchId);
}

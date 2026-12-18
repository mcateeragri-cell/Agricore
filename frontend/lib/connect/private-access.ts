import "server-only";

// Private McAteer Agricultural Services Ltd deployment.
// This is an identifier, not a credential. Never authorize using a client flag.
export const CONNECT_COMPANY_ID = "18c78907-3f06-4b15-8151-921a31a157f6";
export function isConnectCompany(companyId: unknown): boolean {
  return typeof companyId === "string" && companyId === CONNECT_COMPANY_ID;
}
export function mayUseConnect(auth: {
  companyId: string;
  role: string;
  operationsScope: string;
} | null | undefined): boolean {
  return !!auth && isConnectCompany(auth.companyId) &&
    ["company_admin", "administrator", "service_manager"].includes(auth.role) &&
    auth.operationsScope !== "own_jobs";
}

export const commercialScopes = ["service", "parts", "machinery_sale", "general"] as const;
export type RegisterScope = typeof commercialScopes[number];
export function isRegisterScope(value: string): value is RegisterScope {
  return commercialScopes.some((scope) => scope === value);
}
export const scopeLabels: Record<RegisterScope, string> = { service: "Service", parts: "Parts", machinery_sale: "Machinery sales", general: "General" };
export function registerScopeLabel(value: string) { return isRegisterScope(value) ? scopeLabels[value] : "All departments"; }
// The caller obtains the role from the authenticated company context, never the URL.
export function quoteRegisterScope(role: string, requested: string): RegisterScope | "all" | "none" {
  if (role === "service_manager") return "service";
  if (role === "sales_manager" || role === "salesperson") return "machinery_sale";
  if (role === "parts_manager" || role === "parts_advisor") return "parts";
  if (["company_admin", "administrator", "office", "read_only"].includes(role)) return isRegisterScope(requested) ? requested : "all";
  return "none";
}
export function scopedRegisterHref(path: string, scope: string) {
  return isRegisterScope(scope) ? path + "?scope=" + encodeURIComponent(scope) : path;
}
export function normaliseRegisterStatus(value: string | null) {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
export const quoteViews = [
  { value: "active", label: "Active" }, { value: "draft", label: "Draft" },
  { value: "awaiting", label: "Awaiting response" }, { value: "accepted", label: "Accepted" },
  { value: "expired", label: "Expired" }, { value: "rejected", label: "Rejected" },
  { value: "converted", label: "Converted" }, { value: "sent", label: "Sent" },
  { value: "viewed", label: "Viewed" }, { value: "all", label: "All quotes" },
] as const;
export type QuoteView = typeof quoteViews[number]["value"];
export function quoteMatchesView(status: string, view: QuoteView) {
  const value = normaliseRegisterStatus(status);
  if (view === "all") return true;
  if (view === "active") return ["draft", "sent", "viewed", "accepted"].includes(value);
  if (view === "awaiting") return ["sent", "viewed"].includes(value);
  return value === view;
}
export function matchesRegisterSearch(search: string, fields: (string | null | undefined)[]) {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const value = fields.filter(Boolean).join(" ").toLowerCase();
  return terms.every((term) => value.includes(term));
}
export function pageWindow<T>(rows: T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), pages);
  const offset = (currentPage - 1) * pageSize;
  return { rows: rows.slice(offset, offset + pageSize), pages, currentPage, first: rows.length ? offset + 1 : 0, last: Math.min(offset + pageSize, rows.length) };
}
export type InvoiceRegisterRow = {
  status: string; total: number | string | null; amount_paid: number | string | null;
  due_date: string | null; issue_date: string | null; paid_at: string | null;
};
const receivableStatuses = ["approved", "sent", "part_paid", "overdue"];
export function invoiceAmount(value: number | string | null) {
  if (value === null || (typeof value === "string" && !value.trim())) return null;
  const n = Number(value);
  const cents = Math.round(n * 100);
  return Number.isFinite(n) && Number.isSafeInteger(cents) ? cents / 100 : null;
}
export function invoiceBalance(row: InvoiceRegisterRow): number | null {
  const status = normaliseRegisterStatus(row.status);
  if (["draft", "void", "paid"].includes(status)) return 0;
  if (!receivableStatuses.includes(status)) return null;
  const total = invoiceAmount(row.total), paid = invoiceAmount(row.amount_paid ?? 0);
  if (total === null || paid === null) return null;
  return Math.max(0, Math.round((total - paid) * 100) / 100);
}
export function dateOnlyLocal(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
function validDateOnly(input: string | null) {
  if (!input) return null;
  const value = input.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}
export function invoiceIsOverdue(row: InvoiceRegisterRow, today: string) {
  const due = validDateOnly(row.due_date);
  return (invoiceBalance(row) ?? 0) > 0 && due !== null && due < today;
}
export const invoiceViews = [
  { value: "all", label: "All invoices" }, { value: "outstanding", label: "Outstanding" },
  { value: "due", label: "Overdue by date" }, { value: "draft", label: "Draft" },
  { value: "approved", label: "Approved" }, { value: "sent", label: "Sent" },
  { value: "part_paid", label: "Part paid" }, { value: "paid", label: "Paid" },
  { value: "overdue", label: "Marked overdue" }, { value: "void", label: "Void" },
] as const;
export type InvoiceView = typeof invoiceViews[number]["value"];
export function invoiceMatchesView(row: InvoiceRegisterRow, view: InvoiceView, today: string) {
  if (view === "all") return true;
  if (view === "outstanding") return (invoiceBalance(row) ?? 0) > 0;
  if (view === "due") return invoiceIsOverdue(row, today);
  return normaliseRegisterStatus(row.status) === view;
}
export function invoiceRegisterTotals<T extends InvoiceRegisterRow>(issuedRows: T[], paidRows: T[]) {
  let invoiced = 0, outstanding = 0, paid = 0, drafts = 0, incomplete = false;
  for (const row of issuedRows) {
    const status = normaliseRegisterStatus(row.status);
    if (status === "draft") { drafts += 1; continue; }
    if (status === "void") continue;
    const balance = invoiceBalance(row), total = invoiceAmount(row.total);
    if (balance === null || total === null) { incomplete = true; continue; }
    invoiced += Math.round(total * 100);
    outstanding += Math.round(balance * 100);
  }
  for (const row of paidRows) {
    if (normaliseRegisterStatus(row.status) !== "paid") continue;
    const amount = invoiceAmount(row.amount_paid ?? row.total);
    if (amount === null) incomplete = true;
    else paid += Math.round(amount * 100);
  }
  return { totalInvoiced: invoiced / 100, outstanding: outstanding / 100, paid: paid / 100, drafts, incomplete };
}
export function resolveQuoteContext(customers: { id: string }[], machines: { id: string; customer_id?: string | null }[], customerId: string, machineId: string) {
  const customer = customers.find((row) => row.id === customerId);
  const machine = customer && machines.find((row) => row.id === machineId && row.customer_id === customer.id);
  return { customerId: customer?.id ?? "", machineId: machine?.id ?? "", unavailable: Boolean((customerId && !customer) || (machineId && !machine)) };
}

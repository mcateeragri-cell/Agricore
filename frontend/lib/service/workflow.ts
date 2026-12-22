export const activeJobStatuses = ["open", "in_progress", "waiting_parts", "waiting_customer"] as const;
export const jobViews = [
  { value: "active", label: "Active" },
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting_parts", label: "Waiting parts" },
  { value: "waiting_customer", label: "Waiting customer" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All jobs" },
] as const;
export type JobView = typeof jobViews[number]["value"];
export type PriorityFilter = "all" | "urgent" | "high" | "normal" | "low";
export type JobSort = "newest" | "oldest" | "customer";
export type WorklistJob = {
  id: string; jobNumber: string; status: string; priority: string; faultReported: string;
  openedDate: string; engineerName: string; customerName: string; machineName: string; registration: string;
};
export function matchesJobView(status: string, view: JobView) {
  return view === "all" || (view === "active" ? activeJobStatuses.some((s) => s === status) : status === view);
}
export function filterJobs(jobs: WorklistJob[], view: JobView, priority: PriorityFilter, search: string, sort: JobSort) {
  const query = search.trim().toLowerCase();
  const matches = jobs.filter((job) => matchesJobView(job.status, view) &&
    (priority === "all" || job.priority === priority) &&
    (!query || [job.jobNumber, job.customerName, job.machineName, job.registration, job.engineerName, job.faultReported].join(" ").toLowerCase().includes(query)));
  if (sort === "customer") return matches.sort((a, b) => a.customerName.localeCompare(b.customerName));
  if (sort === "oldest") return matches.reverse();
  return matches;
}
export function resolveJobContext(
  customers: { id: string }[],
  machines: { id: string; customerId: string; hours: number | null }[],
  requestedCustomer: string,
  requestedMachine: string,
) {
  const customer = customers.find((item) => item.id === requestedCustomer);
  const machine = customer && machines.find((item) => item.id === requestedMachine && item.customerId === customer.id);
  const unavailable = Boolean((requestedCustomer && !customer) || (requestedMachine && !machine));
  return { customerId: customer?.id ?? "", machineId: machine?.id ?? "", hours: machine?.hours == null ? "" : String(machine.hours), unavailable };
}
export function invoiceBlockReason(input: { savedStatus: string; draftStatus: string; dirty: boolean; timersRunning: boolean; labourValue: number; partsValue: number; allowAdditionalCharges?: boolean }) {
  if (input.savedStatus !== "completed" || input.draftStatus !== "completed" || input.dirty) return "Complete and save the job before creating an invoice.";
  if (input.timersRunning) return "Stop all running labour timers before creating an invoice.";
  if (!input.allowAdditionalCharges && input.labourValue <= 0 && input.partsValue <= 0) return "Add billable labour or parts before creating the invoice.";
  return "";
}

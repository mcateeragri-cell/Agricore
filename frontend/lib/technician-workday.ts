import type { TechnicianDashboardJob } from "@/types/technician";

export type WorkdayGroup = "active" | "upcoming" | "done" | "cancelled";
export function normaliseStatus(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
export function workdayGroup(job: Pick<TechnicianDashboardJob, "assignmentStatus" | "status">): WorkdayGroup {
  const assignment = normaliseStatus(job.assignmentStatus);
  const status = normaliseStatus(job.status);
  if (assignment === "cancelled" || status === "cancelled" || status === "canceled") return "cancelled";
  if (["completed","closed","invoiced"].includes(assignment) || ["completed","closed","invoiced"].includes(status)) return "done";
  if (["travelling","confirmed","in_progress"].includes(assignment)) return "active";
  return "upcoming";
}
export function sortWorkday(jobs: TechnicianDashboardJob[]) {
  const rank: Record<WorkdayGroup, number> = { active:0, upcoming:1, done:2, cancelled:3 };
  const activeRank = (job: TechnicianDashboardJob) => {
    const status = normaliseStatus(job.assignmentStatus);
    return status === "in_progress" ? 0 : status === "travelling" ? 1 : 2;
  };
  return [...jobs].sort((a,b) => rank[workdayGroup(a)] - rank[workdayGroup(b)] ||
    (workdayGroup(a)==="active"&&workdayGroup(b)==="active" ? activeRank(a)-activeRank(b) : 0) ||
    (Date.parse(a.scheduledStart)||0)-(Date.parse(b.scheduledStart)||0) || a.assignmentId.localeCompare(b.assignmentId));
}
export function matchWorkday(job: TechnicianDashboardJob, query: string) {
  const q=query.trim().toLowerCase();
  return !q || [job.jobNumber,job.customer?.name,job.machine?.displayName,job.machine?.serialNumber,job.machine?.registration,job.faultReported,job.engineerName].some(v=>v?.toLowerCase().includes(q));
}
export function localDay(date: Date) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
export function shiftWorkday(value: string, days: number) {
  const date = new Date(value+"T12:00:00");
  if (!Number.isFinite(date.getTime())) return value;
  date.setDate(date.getDate()+days);
  return localDay(date);
}
export function validWorkday(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value+"T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===value;
}
export function validPartQuantity(value: string, max?: number) {
  const n = Number(value);
  return value.trim()!=="" && Number.isFinite(n) && n>0 && (max===undefined || (Number.isFinite(max)&&n<=max));
}
export function isTerminalJob(status: string, assignment: string, completion: string) {
  return ["completed","closed","invoiced","cancelled","canceled"].includes(normaliseStatus(status)) ||
    ["completed","closed","invoiced","cancelled","canceled"].includes(normaliseStatus(assignment)) ||
    ["submitted","approved"].includes(normaliseStatus(completion));
}

export function offlineDraftAllowed(path: string, method: string, body: unknown) {
  if (!body || typeof body !== "object" || !("action" in body)) return false;
  return (/^\/api\/technician\/jobs\/[^/]+\/complete$/.test(path) && method === "POST" && body.action === "save_draft") ||
    (/^\/api\/technician\/jobs\/[^/]+$/.test(path) && method === "PATCH" && body.action === "update_service_checklist");
}

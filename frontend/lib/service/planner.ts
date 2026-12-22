// Pure scheduling display helpers; all write validation remains server-side.
export function clippedHours(start: unknown, end: unknown, from: Date, to: Date) {
  const a = Math.max(new Date(String(start ?? "")).getTime(), from.getTime());
  const b = Math.min(new Date(String(end ?? "")).getTime(), to.getTime());
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? (b - a) / 3_600_000 : 0;
}
export function shiftDayKey(value: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value + "T12:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) return value;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
export function matchesPlanner(query: string, ...fields: (string | null | undefined)[]) {
  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).filter(Boolean).every(word => haystack.includes(word));
}
export function isUrgent(priority: string) {
  return ["urgent","critical","emergency","high"].includes(priority.trim().toLowerCase());
}
export function canReassign(status: string) {
  return ["scheduled","confirmed"].includes(status.trim().toLowerCase());
}
export function byTechnician<T extends {userId:string}>(rows: readonly T[]) {
  const result = new Map<string,T[]>();
  for(const row of rows) {
    let bucket=result.get(row.userId);
    if(!bucket){bucket=[];result.set(row.userId,bucket);}
    bucket.push(row);
  }
  return result;
}

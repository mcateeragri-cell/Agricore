import type { WorkKind, WorkSection } from "./office-work";
const priority: readonly WorkKind[] = ["completion_review", "billing_check", "charge_review", "unbilled_jobs", "overdue", "quote_followup", "late_orders", "order_followup"];
export function dailyBriefing(groups: readonly WorkSection[]) {
 return priority.flatMap(kind => {
  const matches=groups.filter(g=>g.kind===kind);
  if (!matches.length) return [];
  const g=matches[0];
  const valid=matches.length===1 && g.count!==null && Number.isSafeInteger(g.count) && g.count>=g.rows.length;
  return [{kind,count:valid?g.count:null,loaded:valid?g.rows.length:0}];
 });
}

export function deviceStatus(enabled: boolean, received: string | null, now = Date.now()) {
  if (!enabled) return 'Disabled';
  if (!received) return 'Awaiting health report';
  const age = now - Date.parse(received);
  if (!Number.isFinite(age) || age < -60000) return 'Unknown';
  return age > 180000 ? 'Health report overdue' : 'Reporting';
}
export function storagePercent(used: unknown, total: unknown): number | null {
  if (typeof used !== 'number' || typeof total !== 'number' || !Number.isFinite(used) || !Number.isFinite(total) || used < 0 || total <= 0 || used > total) return null;
  return Math.round(used / total * 100);
}

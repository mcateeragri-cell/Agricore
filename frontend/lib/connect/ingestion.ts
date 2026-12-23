export class PayloadError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export async function readPayload(req: Request, limit: number): Promise<Record<string, unknown>> {
  const declared = req.headers.get('content-length');
  if (declared !== null && Number(declared) > limit) throw new PayloadError('Payload too large', 413);
  const reader = req.body?.getReader();
  if (!reader) throw new PayloadError('Missing payload');
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); throw new PayloadError('Payload too large', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  let body: unknown;
  try { body = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks))); }
  catch { throw new PayloadError('Invalid JSON'); }
  if (!isObject(body)) throw new PayloadError('Expected JSON object');
  return body;
}
export const finite = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
export const u64 = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(v) && (v.length < 20 || v <= '18446744073709551615');
export function telemetryRow(b: Record<string, unknown>, now = Date.now()) {
  const timestamp = typeof b.recorded_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(b.recorded_at) ? Date.parse(b.recorded_at) : NaN;
  if (!finite(b.latitude,-90,90) || !finite(b.longitude,-180,180) || !finite(timestamp,now-30*86400000,now+60000)) throw new PayloadError('Invalid position or timestamp');
  const row: Record<string, unknown> = {recorded_at:new Date(timestamp).toISOString(),latitude:b.latitude,longitude:b.longitude};
  for (const [key,min,max] of [['rpm',0,15000],['engine_hours',0,1000000],['fuel_percent',0,100],['speed_kph',0,300],['coolant_c',-60,250],['fuel_lph',0,1000],['adblue_percent',0,100]] as const) {
    if (b[key]!=null && !finite(b[key],min,max)) throw new PayloadError(`Invalid ${key}`);
    row[key]=b[key]??null;
  }
  const networks=b.networks??[], faults=b.faults??[];
  if (!Array.isArray(networks)||networks.length>4||networks.some(n=>!isObject(n)||!finite(n.channel,1,4)||!Number.isInteger(n.channel))||new Set(networks.map(n=>n.channel)).size!==networks.length) throw new PayloadError('Invalid networks');
  if (!Array.isArray(faults)||faults.length>100||faults.some(f=>!isObject(f))) throw new PayloadError('Invalid faults');
  return {...row,networks,faults};
}

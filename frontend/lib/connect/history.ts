export const sensors = ['rpm','engine_hours','coolant_c','fuel_percent','fuel_lph','speed_kph','oil_pressure_kpa','battery_voltage','engine_load','adblue_percent'] as const;
export type HistoryRow = {boot_id:string;sequence:string;utc_ms:string|null;received_at:string;payload:Record<string,unknown>};
export function recordedTime(row:HistoryRow, now=Date.now()) {
 const n=Number(row.utc_ms); return row.utc_ms && Number.isSafeInteger(n)&&n>=1704067200000&&n<=now+60000?n:null;
}
export function chronological(rows:HistoryRow[],now=Date.now()) {return rows.filter(r=>recordedTime(r,now)!==null).sort((a,b)=>Number(a.utc_ms)-Number(b.utc_ms));}
export function sensorReading(payload:Record<string,unknown>,index:number) {
 const value=payload[sensors[index]]; const source=Array.isArray(payload.sources)?payload.sources[index]:null;
 const conflict=Array.isArray(payload.conflicts)&&payload.conflicts[index]===true;
 const validSource=typeof source==='number'&&Number.isInteger(source)&&source>=0&&source<1024&&source%256<254;
 return {value:!conflict&&typeof value==='number'&&Number.isFinite(value)?value:null,channel:validSource?Math.floor(source/256)+1:null,address:validSource?source%256:null,conflict};
}

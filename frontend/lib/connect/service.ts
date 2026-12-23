export function numberOrNull(v:unknown):number|null {if(typeof v!=='number'&&(typeof v!=='string'||!v.trim()))return null;const n=Number(v);return Number.isFinite(n)?n:null;}
export function observedHours(sample:{engine_hours:unknown;recorded_at:unknown;networks?:unknown}|null,baseline:unknown,now=Date.now()) {
 const h=numberOrNull(sample?.engine_hours),b=numberOrNull(baseline),t=typeof sample?.recorded_at==='string'?Date.parse(sample.recorded_at):NaN;
 if(h===null||h<0||!Number.isFinite(t)||t>now||now-t>86400000||b===null||b<0||h<b)return null;
 if(!Array.isArray(sample?.networks)||!sample.networks.length||sample.networks.some(n=>!n||typeof n!=='object'||n.state==='simulated'))return null;
 return h;
}
export function serviceObservation(next:unknown,hours: number|null,warning:unknown){const n=numberOrNull(next),w=numberOrNull(warning);if(n===null||n<0||hours===null)return null;const remaining=n-hours;return {remaining,status:remaining<0?'overdue':remaining===0?'due':w!==null&&w>=0&&remaining<=w?'due soon':'not due'};}

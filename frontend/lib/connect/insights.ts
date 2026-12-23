import type {HistoryRow} from './history';
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
export function faultSummary(rows:HistoryRow[]){
 const groups=new Map<string,{channel:number;address:number;spn:number;fmi:number;count:number;latest:string;time:number;uncertain:boolean}>();
 for(const r of rows){const p=r.payload; if(!int(p.can_channel,1,4)||!int(p.source_address,0,253)||!int(p.spn,0,524287)||!int(p.fmi,0,31)||typeof p.event!=='string'||!['new','updated','cleared','unknown','restored'].includes(p.event))continue;
 const key=[p.can_channel,p.source_address,p.spn,p.fmi].join(':');const t=Number(r.utc_ms);const valid=Number.isSafeInteger(t)&&t>=1704067200000&&t<=Date.now()+60000;const old=groups.get(key);
 if(!old){groups.set(key,{channel:p.can_channel,address:p.source_address,spn:p.spn,fmi:p.fmi,count:1,latest:p.event,time:valid?t:0,uncertain:!valid});continue;}
 old.count++;if(!valid||t===old.time)old.uncertain=true;if(valid&&t>old.time){old.time=t;old.latest=p.event;}
 }return [...groups.values()].sort((a,b)=>b.time-a.time);
}
export function distanceKm(a:{lat:number;lon:number},b:{lat:number;lon:number}){const rad=Math.PI/180;const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.min(1,h)));}
export function gpsHistory(rows:HistoryRow[]){const fixes=rows.flatMap(r=>{const lat=r.payload.latitude,lon=r.payload.longitude,t=Number(r.utc_ms);return typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&Number.isSafeInteger(t)&&t>=1704067200000&&t<=Date.now()+60000?[{lat,lon,t}]:[];}).sort((a,b)=>a.t-b.t);let km=0,gaps=0,segments=0;for(let i=1;i<fixes.length;i++){const dt=(fixes[i].t-fixes[i-1].t)/1000;const d=distanceKm(fixes[i-1],fixes[i]);if(dt<=0||dt>300||d/dt*3600>150){gaps++;continue;}km+=d;segments++;}return {fixes,km,gaps,segments};}

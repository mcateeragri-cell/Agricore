'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useNavigationUser} from '@/Components/navigation/use-navigation-user';
import {deviceStatus,storagePercent} from '@/lib/connect/device-status';
type Row={id:string;make:string;model:string;device:{id:string;enabled:boolean}|null;health:{received_at:string;firmware_version:string;pending:number;signal_raw:number|null;sd_total:number|null;sd_used:number|null}|null};
type Data={machines:Row[];canManage:boolean;limited:boolean};
export default function DeviceRegister(){
 const {userState,loading}=useNavigationUser();
 const scope=`${userState.activeCompany?.id}:${userState.activeBranchId}:${userState.role}`;
 if(loading||!userState.activeCompany)return null;
 return <Register key={scope}/>;
}
function Register(){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('Registered'),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let active=true;let pending=false;const controller=new AbortController();async function load(){if(pending)return;pending=true;try{const r=await fetch('/api/connect/devices',{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error();const b=await r.json();if(active){setData(b);setError('');}}catch{if(active){setData(null);setError('Unable to load device register. Retry or check access.');}}finally{pending=false;}}void load();const timer=setInterval(load,15000);return()=>{active=false;controller.abort();clearInterval(timer);};},[refresh]);
 const rows=data?.machines??[];const status=(m:Row)=>m.device?deviceStatus(m.device.enabled,m.health?.received_at??null):'Not registered';
 const visible=rows.filter(m=>(filter==='All'||(filter==='Registered'?!!m.device:status(m)===filter))&&`${m.make} ${m.model} ${m.device?.id??''} ${m.health?.firmware_version??''}`.toLowerCase().includes(search.toLowerCase()));
 return <section className="space-y-5"><div className="flex flex-wrap justify-between items-center gap-3"><div><Link href="/connect" className="text-sm underline">Fleet overview</Link><h1 className="text-2xl font-bold">Device management</h1><p className="text-sm opacity-70">Registration, firmware and communication health · refreshes every 15 seconds</p></div><button className="rounded-lg border px-4 py-2" onClick={()=>setRefresh(v=>v+1)}>Refresh</button></div>
 {error&&<p role="alert">{error}</p>}{!data&&!error&&<p>Loading devices…</p>}{data&&<>{data.limited&&<p role="alert">Machine scope is capped at 1,000; totals may be incomplete.</p>}<div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[['Registered',rows.filter(m=>m.device).length],['Reporting',rows.filter(m=>status(m)==='Reporting').length],['Needs attention',rows.filter(m=>m.device?.enabled&&status(m)!=='Reporting').length],['Disabled',rows.filter(m=>status(m)==='Disabled').length]].map(([label,count])=><div key={label} className="rounded-xl border p-4"><p className="text-sm opacity-70">{label}</p><strong className="text-2xl">{count}</strong></div>)}</div>
 <div className="flex flex-wrap gap-3"><input aria-label="Search devices" placeholder="Search machine, ID or firmware" className="rounded-lg border p-2 flex-1" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Device status" className="rounded-lg border p-2" value={filter} onChange={e=>setFilter(e.target.value)}>{['Registered','All','Reporting','Health report overdue','Awaiting health report','Unknown','Disabled','Not registered'].map(s=><option key={s}>{s}</option>)}</select></div>
 <p className="text-sm opacity-70">Health reporting is separate from live machine telemetry. Reports older than three minutes are flagged. {data.canManage?'Open a machine and select Settings to register, rotate credentials or disable its unit.':'Read-only device access.'}</p>
 <div className="grid gap-3 lg:grid-cols-2">{visible.map(m=>{const h=m.health;const sd=storagePercent(h?.sd_used,h?.sd_total);return <article key={m.id} className="rounded-xl border p-4 space-y-3"><div className="flex justify-between gap-2"><h2 className="font-semibold">{m.make} {m.model}</h2><span className="text-sm">{status(m)}</span></div><p className="text-xs break-all opacity-70">{m.device?.id??'No device assigned'}</p><dl className="grid grid-cols-2 gap-3 text-sm">{[['Firmware',h?.firmware_version],['Pending uploads',h?.pending],['Signal (raw)',h?.signal_raw],['SD used',sd===null?null:`${sd}%`],['Last health report',h?.received_at?new Date(h.received_at).toLocaleString('en-GB'):null]].map(([label,value])=><div key={label}><dt className="opacity-70">{label}</dt><dd className="font-medium">{value??'Unavailable'}</dd></div>)}</dl><Link className="inline-block rounded-lg border px-3 py-2 text-sm" href={`/machines/connect/${m.id}`}>{!m.device&&data.canManage?'Register in machine settings':'Open machine / settings'}</Link></article>;})}</div>{!visible.length&&<p>No matching devices.</p>}</>}
 </section>;
}

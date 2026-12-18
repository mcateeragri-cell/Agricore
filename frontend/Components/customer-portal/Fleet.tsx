'use client';
import {useEffect,useState} from 'react';
type Connect={recorded_at:string|null;gps_recorded_at:string|null;simulated:boolean;rpm:number|null;speed_kph:number|null;engine_hours:number|null;fuel_percent:number|null;adblue_percent:number|null;latitude:number|null;longitude:number|null;utilisation:{moving:number;stationary:number;observed:number}|null};
type Machine={connect?:Connect;id:string;make:string;model:string;machine_type:string;year:number|null;registration:string|null;serial_number:string|null;hours:number|null};
type Job={id:string;machine_id:string|null;job_number:string|null;status:string;opened_date:string|null};
type Service={machine_id:string;name:string;dueHours:number|null;dueDate:string|null};
type Data={machines:Machine[];jobs:Job[];services:Service[]};
export default function Fleet(props:{provider:string;colour:string}){
 return <FleetContent key={props.provider} {...props}/>;
}
function FleetContent({provider,colour}:{provider:string;colour:string}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[tab,setTab]=useState('Fleet');
 useEffect(()=>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  async function load(){
   try{
    const r=await fetch('/api/portal/fleet?provider='+encodeURIComponent(provider),{cache:'no-store',signal:controller.signal});
    if(!r.ok)throw Error();
    const result=await r.json();
    if(!controller.signal.aborted){
     setData(result);
     setError('');
    }
   }catch{
    if(!controller.signal.aborted){
     setData(null);
     setError('Unable to load records. Retrying automatically.');
    }
   }finally{
    if(!controller.signal.aborted)timer=setTimeout(load,10000);
   }
  }
  void load();
  return ()=>{controller.abort();clearTimeout(timer);};
 },[provider]);
 if(error)return <p role="alert">{error}</p>;if(!data)return <p>Loading your records…</p>;
 const active=data.jobs.filter(j=>!['completed','cancelled','invoiced'].includes(j.status));const history=data.jobs.filter(j=>['completed','invoiced'].includes(j.status));
 const label=(id:string|null)=>{const m=data.machines.find(x=>x.id===id);return m?`${m.make||''} ${m.model||''}`:'General job';};
 return <div className="space-y-5"><div className="grid grid-cols-3 gap-2">{[['Machines',data.machines.length],['Active jobs',active.length],['Service schedules',data.services.length]].map(([name,n])=><div key={name} className="rounded-xl border bg-white p-3"><p className="text-xs">{name}</p><p className="text-2xl font-bold">{n}</p></div>)}</div><nav className="flex flex-wrap gap-2" aria-label="Portal sections">{['Fleet','Active jobs','History','Servicing'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)} className="rounded-lg border px-4 py-2 font-medium" style={tab===t?{borderColor:colour,background:'#103D2E',color:'#fff'}:{background:'#fff',color:'#172033'}}>{t}</button>)}</nav>
 {tab==='Fleet'&&<div className="grid gap-3 sm:grid-cols-2">{data.machines.map(m=><article key={m.id} className="rounded-xl border bg-white p-4"><h3 className="font-bold text-lg">{label(m.id)}</h3><p>{m.machine_type} {m.year}</p><dl className="mt-3 text-sm space-y-1"><div>Registration: {m.registration||'Not recorded'}</div><div>Serial: {m.serial_number||'Not recorded'}</div><div>Hours: {m.hours??'Not recorded'}</div></dl>{m.connect&&<div className="border-t mt-3 pt-3 text-sm space-y-1"><strong>Connected machine</strong>
{m.connect.simulated&&<p className="text-amber-700 font-semibold">SIMULATED TELEMETRY - not actual machine readings</p>}
<p className="text-xs text-slate-600">Last telemetry: {m.connect.recorded_at?new Date(m.connect.recorded_at).toLocaleString('en-GB'):'Unavailable'}</p>
<p className="text-xs text-slate-600">Last GPS fix: {m.connect.gps_recorded_at?new Date(m.connect.gps_recorded_at).toLocaleString('en-GB'):'Unavailable'}</p><p>{!m.connect.recorded_at||Date.now()-Date.parse(m.connect.recorded_at)>120000?'Last known / offline':m.connect.rpm===0?'Stopped':m.connect.rpm==null?'Online — status unknown':m.connect.speed_kph===0?'Stationary running':m.connect.speed_kph==null?'Engine running':'Moving'}</p><p>Engine hours: {m.connect.engine_hours!=null?m.connect.engine_hours.toFixed(1)+' h':'Unavailable'}</p><p>Fuel: {m.connect.fuel_percent!=null?m.connect.fuel_percent.toFixed(1)+'%':'Unavailable'} · AdBlue: {m.connect.adblue_percent!=null?m.connect.adblue_percent.toFixed(1)+'%':'Unavailable'}</p>{m.connect.latitude!=null&&m.connect.longitude!=null&&Math.abs(m.connect.latitude)<=90&&Math.abs(m.connect.longitude)<=180&&<a className="underline" target="_blank" rel="noreferrer" href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(m.connect.latitude+','+m.connect.longitude)}>Last known location</a>}{m.connect.utilisation&&<p>Last 24h: moving {(m.connect.utilisation.moving/3600).toFixed(1)}h · stationary running {(m.connect.utilisation.stationary/3600).toFixed(1)}h · observed {(m.connect.utilisation.observed/3600).toFixed(1)}h</p>}</div>}</article>)}{!data.machines.length&&<p>No machinery registered.</p>}</div>}
 {(tab==='Active jobs'||tab==='History')&&<div className="space-y-2">{(tab==='Active jobs'?active:history).map(j=><article key={j.id} className="rounded-xl border bg-white p-4"><h3 className="font-semibold">{j.job_number||'Job'} · {label(j.machine_id)}</h3><p className="capitalize">{j.status.replaceAll('_',' ')}</p><p className="text-sm">Opened: {j.opened_date||'Not recorded'}</p></article>)}{!(tab==='Active jobs'?active:history).length&&<p>No jobs to display.</p>}</div>}
 {tab==='Servicing'&&<div className="space-y-2">{data.services.map((s,i)=><article key={i} className="rounded-xl border bg-white p-4"><h3 className="font-semibold">{label(s.machine_id)} · {s.name}</h3><p>Due hours: {s.dueHours??'Not recorded'}</p><p>Due date: {s.dueDate??'Not recorded'}</p></article>)}{!data.services.length&&<p>No service schedules assigned.</p>}</div>}<p className="text-xs text-slate-600">Showing up to 500 machines and recent jobs. Contact your provider for older records.</p></div>;
}

"use client";
import {useEffect,useState,useRef} from "react";
import Link from "next/link";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
type Sample={recorded_at:string;latitude:number;longitude:number;rpm:number|null;engine_hours:number|null;fuel_percent:number|null;speed_kph:number|null;coolant_c:number|null;fuel_lph:number|null;adblue_percent:number|null;networks:unknown[];faults:unknown[]};
type Machine={id:string;make:string;model:string;machine_type:string;device:{id:string;enabled:boolean}|null;latest:Sample|null};
function status(m:Machine){const s=m.latest;return !m.device?.enabled||!s||Date.now()-Date.parse(s.recorded_at)>120000?["Offline","#64748b"]:s.faults.length?["Fault","#dc2626"]:s.rpm==null?["Online","#2563eb"]:s.rpm===0?["Stopped","#64748b"]:(s.speed_kph===0?["Idling","#d97706"]:["Running","#15803d"]);}
let mapsPromise:Promise<any>|undefined;
function maps(){if(!mapsPromise)mapsPromise=new Promise((resolve,reject)=>{const key=process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;if(!key){reject(Error("Google Maps API key required"));return;}const g=window as any;if(g.google?.maps?.Map){resolve(g.google.maps);return;}const script=document.createElement("script");script.src=`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=agricoreConnectMapsReady`;g.agricoreConnectMapsReady=()=>resolve(g.google.maps);script.onerror=()=>reject(Error("Google Maps failed to load"));document.head.appendChild(script);});return mapsPromise;}
function FleetMap({rows,history=[]}:{rows:Machine[];history?:Sample[]}){const el=useRef<HTMLDivElement>(null);const map=useRef<any>(null);const markers=useRef<any[]>([]);const fitted=useRef(false);const [error,setError]=useState("");useEffect(()=>{let cancelled=false;maps().then(g=>{if(cancelled||!el.current)return;if(!map.current)map.current=new g.Map(el.current,{center:{lat:54.35,lng:-6.3},zoom:8,mapTypeControl:true,streetViewControl:false});markers.current.forEach(m=>m.setMap(null));markers.current=[];const bounds=new g.LatLngBounds();for(const m of rows){if(!m.latest)continue;const pos={lat:m.latest.latitude,lng:m.latest.longitude};bounds.extend(pos);const color=status(m)[1];const excavator=/excavator|digger/i.test(m.machine_type);const path=excavator?"M3 18 H23 V22 H3 Z M6 17 V8 H14 L18 17 Z M14 8 L24 2 L29 13 L25 15 L22 6 L17 12 Z":"M4 15 A6 6 0 1 0 16 15 A6 6 0 1 0 4 15 M20 19 A4 4 0 1 0 28 19 A4 4 0 1 0 20 19 M8 8 V1 H18 V12 H26 V15 H18 L15 9 Z";const marker=new g.Marker({map:map.current,position:pos,title:`${m.make} ${m.model} â€” ${status(m)[0]}`,icon:{path,fillColor:color,fillOpacity:1,strokeColor:"white",strokeWeight:1.4,scale:1.4,anchor:new g.Point(15,12)}});marker.addListener("click",()=>{window.location.href=`/machines/connect/${encodeURIComponent(m.id)}`});markers.current.push(marker);}if(history.length>1){const line=new g.Polyline({map:map.current,path:[...history].reverse().map(s=>({lat:s.latitude,lng:s.longitude})),strokeColor:"#2563eb",strokeWeight:3});markers.current.push(line);}if(!fitted.current&&!bounds.isEmpty()){map.current.fitBounds(bounds);if(rows.filter(m=>m.latest).length===1)map.current.setZoom(16);fitted.current=true;}}).catch(e=>{if(!cancelled)setError(String(e.message));});return()=>{cancelled=true;markers.current.forEach(m=>m.setMap(null));};},[rows,history]);return <><div ref={el} className="h-[420px] w-full rounded-xl bg-slate-100" style={error?{display:"none"}:undefined}/>{error&&<p className="p-4 text-sm">{error}. Please check Google Maps configuration.</p>}</>;}
export default function ConnectFleet({machineId,showMachineList=false}:{machineId?:string;showMachineList?:boolean}){const {userState,loading}=useNavigationUser();const company=userState.activeCompany?.id;const branch=userState.activeBranchId;const allowed=userState.branchAccess?.operationsScope!=="own_jobs"&&["company_admin","administrator","service_manager"].includes(userState.role??"");const [rows,setRows]=useState<Machine[]>([]);const [history,setHistory]=useState<Sample[]>([]);const [error,setError]=useState("");const [secret,setSecret]=useState("");const [filter,setFilter]=useState("");const [busy,setBusy]=useState(false);const [scope,setScope]=useState("");const scopeKey=`${company}:${branch}:${machineId??""}`;
useEffect(()=>{setRows([]);setHistory([]);setSecret("");setError("");setScope("");if(!allowed||loading||!company)return;let active=true;let pending=false;async function refresh(){if(pending)return;pending=true;try{const r=await fetch(`/api/connect${machineId?`?machine=${encodeURIComponent(machineId)}`:""}`,{cache:"no-store"});const b=await r.json();if(!r.ok)throw Error(b.error);if(active){setRows(b.machines);setHistory(b.history??[]);setError("");setScope(scopeKey);}}catch(e){if(active){setError(e instanceof Error?e.message:"Unable to load Connect");setRows([]);setHistory([]);}}finally{pending=false;}}void refresh();const timer=setInterval(refresh,10000);return()=>{active=false;clearInterval(timer);};},[allowed,loading,company,branch,machineId,scopeKey]);
async function configure(action:string){if(!machineId||busy)return;setBusy(true);setSecret("");try{const r=await fetch("/api/connect",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({machine_id:machineId,action})});const b=await r.json();if(!r.ok)throw Error(b.error);setSecret(b.token?`Device ID: ${b.device_id} | Token: ${b.token}`:"Device disabled");}catch(e){setError(e instanceof Error?e.message:"Configuration failed");}finally{setBusy(false);}}
if(loading||!allowed||!company)return null;const visible=scope===scopeKey?rows:[];const filtered=visible.filter(m=>`${m.make} ${m.model} ${m.machine_type} ${status(m)[0]}`.toLowerCase().includes(filter.toLowerCase()));const m=visible[0];const s=m?.latest;return <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 dark:bg-slate-900 dark:border-slate-700"><div className="flex flex-wrap items-center justify-between gap-3 mb-4"><div><h2 className="text-xl font-bold">AgriCore Connect {machineId&&m?`Â· ${m.make} ${m.model}`:""}</h2><p className="text-sm text-slate-500">GPS & machine telemetry Â· updates every 10 seconds</p></div>{machineId?<Link href="/connect">Fleet overview</Link>:<input className="border rounded-lg p-2" placeholder="Filter machines or status" value={filter} onChange={e=>setFilter(e.target.value)}/>}</div>{error&&<p role="alert" className="text-red-600 mb-3">{error}</p>}<FleetMap key={scopeKey} rows={machineId?filtered:filtered.filter(m=>m.device?.enabled)} history={machineId&&scope===scopeKey?history:[]}/>{!machineId ? (showMachineList ? (
  <div className="mt-6">
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-6">
      {[
        ["Registered", visible.filter(x=>x.device?.enabled).length, "#2563eb"],
        ["Running", visible.filter(x=>status(x)[0]==="Running").length, "#15803d"],
        ["Idling", visible.filter(x=>status(x)[0]==="Idling").length, "#d97706"],
        ["Stopped", visible.filter(x=>status(x)[0]==="Stopped").length, "#64748b"],
        ["Offline", visible.filter(x=>x.device?.enabled&&status(x)[0]==="Offline").length, "#64748b"],
        ["Faults", visible.filter(x=>status(x)[0]==="Fault").length, "#dc2626"]
      ].map(([label,value,color])=>(
        <div key={String(label)} className="rounded-xl border p-4">
          <p className="text-sm text-slate-500">{label}</p>
          <p className="text-3xl font-bold mt-1" style={{color:String(color)}}>{value}</p>
        </div>
      ))}
    </div>
    <div className="flex items-center justify-between mb-4">
      <div>
        <h3 className="text-lg font-bold">Fleet management</h3>
        <p className="text-sm text-slate-500">Manage machines and telemetry devices</p>
      </div>
      <span className="text-sm text-slate-500">{filtered.length} machines</span>
    </div>
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full text-sm text-left">
        <thead className="bg-slate-50 dark:bg-slate-800">
          <tr>
            {["Machine","Type","Status","Engine hours","Fuel","Last update","Action"].map(h=>(
              <th key={h} className="p-3 whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.map(x=>(
            <tr key={x.id} className="border-t hover:bg-slate-50 dark:hover:bg-slate-800">
              <td className="p-3 font-semibold">{x.make} {x.model}</td>
              <td className="p-3">{x.machine_type||"-"}</td>
              <td className="p-3 whitespace-nowrap" style={{color:x.device?status(x)[1]:"#64748b"}}>
                {!x.device?"Not registered":!x.device.enabled?"Disabled":status(x)[0]}
              </td>
              <td className="p-3">{x.latest?.engine_hours??"-"}</td>
              <td className="p-3">{x.latest?.fuel_percent!=null?`${x.latest.fuel_percent}%`:"-"}</td>
              <td className="p-3 whitespace-nowrap">{x.latest?new Date(x.latest.recorded_at).toLocaleString():"No telemetry"}</td>
              <td className="p-3">
                <Link href={`/machines/connect/${x.id}`} className="font-semibold text-emerald-700 whitespace-nowrap">
                  {x.device?"View machine":["company_admin","administrator"].includes(userState.role??"")?"Register device":"View machine"}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!filtered.length&&<p className="p-6 text-center text-slate-500">No matching machines</p>}
    </div>
  </div>
):null):m&&<><div className="grid grid-cols-2 md:grid-cols-4 gap-3 my-4">{[["Status",status(m)[0]],["Engine RPM",s?.rpm],["Engine hours",s?.engine_hours],["Fuel %",s?.fuel_percent],["Speed km/h",s?.speed_kph],["Coolant Â°C",s?.coolant_c],["Fuel L/h",s?.fuel_lph],["AdBlue %",s?.adblue_percent]].map(([k,v])=><div key={String(k)} className="border rounded-lg p-3"><p className="text-xs text-slate-500">{k}</p><strong>{v??"Unavailable"}</strong></div>)}</div><p>Last GPS fix: {s?new Date(s.recorded_at).toLocaleString():"None"}</p><h3 className="font-bold mt-4">CAN networks</h3>{[1,2,3,4].map(n=><div key={n} className="border-b py-2">Channel {n}: {JSON.stringify(s?.networks.find(x=>typeof x==="object"&&x!==null&&"channel" in x&&x.channel===n)??"No data")}</div>)}<h3 className="font-bold mt-4">Reported faults</h3><pre className="whitespace-pre-wrap break-all">{s?JSON.stringify(s.faults,null,2):"No telemetry"}</pre><h3 className="font-bold mt-4">Location history</h3><p>{history.length} recent samples displayed on map (maximum 500).</p>{["company_admin","administrator"].includes(userState.role??"")&&<div className="mt-4 border-t pt-4"><h3 className="font-bold">Device settings</h3><button disabled={busy} className="bg-emerald-800 text-white rounded p-2 mr-2" onClick={()=>{if(!m.device||window.confirm("Rotate device token? Existing token will stop working."))void configure("register")}}>{m.device?"Rotate / enable device":"Register device"}</button>{m.device&&<button disabled={busy} className="border rounded p-2" onClick={()=>void configure("disable")}>Disable device</button>}{secret&&<p className="break-all mt-2 select-all">{secret}</p>}</div>}</>}</section>}

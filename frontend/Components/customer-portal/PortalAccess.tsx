"use client";
import {useEffect,useState} from "react";
type Member={id:string;email:string;user_id:string|null;enabled:boolean;expires_at:string};
export default function PortalAccess({customerId}:{customerId:string}){
 const [data,setData]=useState<{enabled:boolean;members:Member[]}|null>(null),[email,setEmail]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const url=`/api/portal/access?customerId=${encodeURIComponent(customerId)}`;
 useEffect(()=>{let active=true;fetch(url,{cache:"no-store"}).then(async r=>{if(r.ok&&active)setData(await r.json());}).catch(()=>{});return()=>{active=false;};},[url]);
 async function update(body:object){setBusy(true);setMessage("");try{const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw new Error(result.error||"Request failed");setData(result);setMessage("Saved. Share the portal link with invited contacts.");}catch(e){setMessage(e instanceof Error?e.message:"Request failed");}finally{setBusy(false);}}
 if(!data)return null;
 return <section className="rounded-xl border p-5 space-y-3"><h2 className="text-lg font-bold">Portal access</h2><p className="text-sm">Company-wide portal: {data.enabled?"Enabled":"Disabled"}</p><button disabled={busy} className="rounded border px-3 py-2" onClick={()=>{if(window.confirm(`${data.enabled?"Disable":"Enable"} portal access for the entire company?`))void update({action:"company",enabled:!data.enabled});}}>{data.enabled?"Disable company portal":"Enable company portal"}</button>
 <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void update({action:"invite",email});}}><input aria-label="Customer email" type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} className="rounded border p-2" placeholder="Customer email"/><button disabled={busy} className="rounded bg-emerald-900 text-white px-3 py-2">Invite / renew</button></form>
 <p className="text-sm">Share <a className="underline" href="/portal" target="_blank" rel="noreferrer">https://app.getagricore.com/portal</a> with the invited contact. Invitations expire after seven days if not activated.</p>
 {data.members.map(m=><div key={m.id} className="flex flex-wrap items-center gap-3 border-t py-2"><span>{m.email}</span><span className="text-sm">{!m.enabled?"Revoked":m.user_id?"Active":Date.parse(m.expires_at)<=Date.now()?"Expired":"Invited"}</span>{m.enabled&&<button disabled={busy} className="underline" onClick={()=>void update({action:"revoke",id:m.id})}>Revoke</button>}</div>)}{message&&<p role="status">{message}</p>}</section>;
}

"use client";
import {useEffect,useState,type FormEvent} from "react";
import Requests from "@/Components/customer-portal/Requests";
import Finance from "@/Components/customer-portal/Finance";
import Fleet from "@/Components/customer-portal/Fleet";
import {supabase} from "@/lib/supabase";
type Provider={id:string;name:string;customer:string;colour:string|null;phone:string|null;email:string|null;logoUrl:string|null};
export default function Portal(){
 const [providers,setProviders]=useState<Provider[]|null>(null),[selected,setSelected]=useState(""),[email,setEmail]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[signedIn,setSignedIn]=useState(false);
 async function load(){
  try{const res=await fetch("/api/portal/dashboard",{cache:"no-store"});
   if(res.status===401){setSignedIn(false);setProviders([]);return;}
   if(!res.ok) throw new Error();
   const data=await res.json();setSignedIn(true);setProviders(data.providers);setSelected(data.providers[0]?.id||"");
  }catch{setMessage("Unable to load portal. Please try again.");setProviders([]);}
 }
 useEffect(()=>{void load();if(new URLSearchParams(window.location.search).has("error"))setMessage("Sign-in link expired or opened in a different browser. Request another link.");},[]);
 async function login(e:FormEvent){e.preventDefault();setBusy(true);setMessage("");try{
  const {error}=await supabase.auth.signInWithOtp({email:email.trim(),options:{emailRedirectTo:`${window.location.origin}/portal/auth`}});
  setMessage(error?"Unable to send sign-in link. Try again later.":"Check your email and open the sign-in link in this browser.");
 }catch{setMessage("Unable to send sign-in link.");}finally{setBusy(false);}}
 async function logout(){await supabase.auth.signOut({scope:"local"});setProviders([]);setSignedIn(false);setSelected("");setMessage("");}
 const p=providers?.find(x=>x.id===selected);const colour=p?.colour&&/^#[0-9a-f]{6}$/i.test(p.colour)?p.colour:"#103D2E";
 return <main className="min-h-dvh bg-slate-100 text-slate-900 p-5 sm:p-10"><div className="mx-auto max-w-5xl space-y-5">
 <header className="rounded-2xl bg-white p-6 shadow-sm border-t-8" style={{borderColor:colour}}>
 {p?.logoUrl&&<img src={p.logoUrl} alt={`${p.name} logo`} className="mb-4 max-h-20 max-w-full object-contain"/>}
 <h1 className="text-2xl font-bold">{p?.name||"Customer portal"}</h1><p className="text-slate-600">{p?"Your service provider workspace":"Secure access to your service providers"}</p>
 {signedIn&&<button onClick={()=>void logout()} className="mt-3 underline">Sign out</button>}
 </header>
 {providers===null?<p>Loading…</p>:!signedIn?<form onSubmit={login} className="rounded-2xl bg-white p-6 space-y-4"><h2 className="font-semibold">Sign in with your invited email</h2><label className="block">Email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} className="mt-2 block w-full rounded border p-3"/></label><button disabled={busy} className="rounded bg-emerald-900 px-5 py-3" style={{color:"#fff",backgroundColor:"#103D2E"}}>{busy?"Sending…":"Email me a sign-in link"}</button></form>:!p?<div className="rounded-2xl bg-white p-6">No active portal access. Contact your service provider for an invitation.</div>:<section className="rounded-2xl bg-white p-6 space-y-4">
 {providers.length>1&&<label className="block">Switch service provider<select value={selected} onChange={e=>setSelected(e.target.value)} className="block w-full rounded border p-2">{providers.map(x=><option key={x.id} value={x.id}>{x.name} — {x.customer}</option>)}</select></label>}
 <h2 className="text-xl font-semibold">Welcome, {p.customer||"customer"}</h2><Fleet key={p.id} provider={p.id} colour={colour}/><Finance key={`finance-${p.id}`} provider={p.id} colour={colour}/><Requests key={`requests-${p.id}`} provider={p.id} colour={colour}/><h3 className="font-semibold">Contact your service provider</h3><p>{p.phone||""}</p><p>{p.email||""}</p></section>}
 {message&&<p role="status" className="rounded bg-white p-4">{message}</p>}<footer className="text-center text-sm text-slate-500">Powered by AgriCore</footer></div></main>;
}

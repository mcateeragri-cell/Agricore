import { NextResponse } from "next/server";
import { connectAccess } from "@/lib/connect/access";
import { randomBytes, createHash } from "node:crypto";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 try {const ctx=await connectAccess(); if(!ctx)return NextResponse.json({error:"Access denied"},{status:403});
 const {db,auth,machines}=ctx; const id=new URL(req.url).searchParams.get("machine");
 const selected=id?machines.filter(m=>m.id===id):machines;
 if(id&&!selected.length)return NextResponse.json({error:"Machine not found"},{status:404});
 if(!selected.length)return NextResponse.json({machines:[]});
 const {data:devices,error}=await db.from("connect_devices").select("id,machine_id,enabled").eq("company_id",auth.companyId).in("machine_id",selected.map(m=>m.id)); if(error)throw error;
 const ids=(devices??[]).map(d=>d.id); const latest=ids.length?await db.from("connect_latest").select("*").in("device_id",ids):{data:[],error:null}; if(latest.error)throw latest.error;
 const rows=selected.map(m=>{const device=devices?.find(d=>d.machine_id===m.id);return {...m,device:device??null,latest:latest.data?.find(s=>s.device_id===device?.id)??null}});
 let history:unknown[]=[]; if(id&&rows[0]?.device){const h=await db.from("connect_samples").select("*").eq("device_id",rows[0].device.id).order("recorded_at",{ascending:false}).limit(500);if(h.error)throw h.error;history=h.data??[];}
 return NextResponse.json({machines:rows,history},{headers:{"Cache-Control":"no-store"}});
 }catch{return NextResponse.json({error:"Connect unavailable. Check database migration and configuration."},{status:500});}
}
export async function POST(req:Request){
 try{const ctx=await connectAccess();if(!ctx||!["company_admin","administrator"].includes(ctx.auth.role))return NextResponse.json({error:"Access denied"},{status:403});
 if(req.headers.get("origin")!==new URL(req.url).origin)return NextResponse.json({error:"Invalid origin"},{status:403});
 const {machine_id,action}=await req.json();if(!ctx.machines.some(m=>m.id===machine_id))return NextResponse.json({error:"Machine not found"},{status:404});
 if(action==="disable"){const {error}=await ctx.db.from("connect_devices").update({enabled:false}).eq("company_id",ctx.auth.companyId).eq("machine_id",machine_id);if(error)throw error;return NextResponse.json({ok:true});}
 if(action!=="register")return NextResponse.json({error:"Invalid action"},{status:400});
 const token=randomBytes(32).toString("hex");const token_hash=createHash("sha256").update(token).digest("hex");
 const {data,error}=await ctx.db.from("connect_devices").upsert({company_id:ctx.auth.companyId,machine_id,token_hash,enabled:true},{onConflict:"machine_id"}).select("id").single();if(error)throw error;
 return NextResponse.json({device_id:data.id,token},{headers:{"Cache-Control":"no-store"}});
 }catch{return NextResponse.json({error:"Unable to configure device"},{status:500});}
}

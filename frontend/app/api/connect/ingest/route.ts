import { CONNECT_COMPANY_ID } from "@/lib/connect/private-access";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const runtime="nodejs";
export async function POST(req:Request){
 try{const token=req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!token)return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=createSupabaseAdmin();const {data:device,error}=await db.from("connect_devices").select("id,company_id,machine_id").eq("company_id",CONNECT_COMPANY_ID).eq("token_hash",createHash("sha256").update(token).digest("hex")).eq("enabled",true).maybeSingle();if(error||!device)return NextResponse.json({error:"Unauthorized"},{status:401});
 const {data:machine}=await db.from("machines").select("id").eq("id",device.machine_id).eq("company_id",device.company_id).maybeSingle();if(!machine)return NextResponse.json({error:"Unauthorized"},{status:401});
 const raw=await req.text();if(raw.length>16000)return NextResponse.json({error:"Payload too large"},{status:413});const b=JSON.parse(raw);
 const finite=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
 if(!finite(b.latitude,-90,90)||!finite(b.longitude,-180,180)||typeof b.recorded_at!=="string"||!Number.isFinite(Date.parse(b.recorded_at))||Date.parse(b.recorded_at)>Date.now()+60000||Date.parse(b.recorded_at)<Date.now()-30*86400000)return NextResponse.json({error:"Invalid position or timestamp"},{status:400});
 const row:Record<string,unknown>={device_id:device.id,recorded_at:new Date(b.recorded_at).toISOString(),latitude:b.latitude,longitude:b.longitude};
 for(const [key,min,max] of [["rpm",0,15000],["engine_hours",0,1000000],["fuel_percent",0,100],["speed_kph",0,300],["coolant_c",-60,250],["fuel_lph",0,1000],["adblue_percent",0,100]] as const){if(b[key]!=null&&!finite(b[key],min,max))return NextResponse.json({error:`Invalid ${key}`},{status:400});row[key]=b[key]??null;}
 if(b.networks!=null&&(!Array.isArray(b.networks)||b.networks.length>4||b.networks.some((n: any)=>!n||!Number.isInteger(n.channel)||n.channel<1||n.channel>4)))return NextResponse.json({error:"Invalid networks"},{status:400});
 if(b.faults!=null&&(!Array.isArray(b.faults)||b.faults.length>100))return NextResponse.json({error:"Invalid faults"},{status:400});
 row.networks=b.networks??[];row.faults=b.faults??[];
 const {error:save}=await db.from("connect_samples").upsert(row,{onConflict:"device_id,recorded_at",ignoreDuplicates:true});if(save)throw save;return NextResponse.json({ok:true});
 }catch{return NextResponse.json({error:"Invalid or unavailable telemetry"},{status:400});}
}

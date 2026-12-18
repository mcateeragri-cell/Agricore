import { CONNECT_COMPANY_ID } from "@/lib/connect/private-access";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const runtime = "nodejs";

export async function POST(req: Request) {
 try {
 const token=req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token) return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=createSupabaseAdmin();
 const {data:d,error}=await db.from("connect_devices").select("id,company_id,machine_id").eq("company_id",CONNECT_COMPANY_ID).eq("token_hash",createHash("sha256").update(token).digest("hex")).eq("enabled",true).maybeSingle();
 if(error) throw error;
 if(!d) return NextResponse.json({error:"Unauthorized"},{status:401});
 const {data:m,error:me}=await db.from("machines").select("id").eq("id",d.machine_id).eq("company_id",d.company_id).maybeSingle();
 if(me) throw me;
 if(!m) return NextResponse.json({error:"Unauthorized"},{status:401});
 const raw=await req.text(); if(raw.length>2048) return NextResponse.json({error:"Too large"},{status:413});
 let b; try {b=JSON.parse(raw);} catch {return NextResponse.json({error:"Invalid JSON"},{status:400});}
 const integer=(v:unknown,max:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max;
 if(!b||typeof b.version!=="string"||!/^[-.0-9A-Za-z]{1,40}$/.test(b.version)||!integer(b.pending,1000000)||!integer(b.free_heap,10000000)||!integer(b.uptime_seconds,4294967295)) return NextResponse.json({error:"Invalid health report"},{status:400});
 if(!Number.isInteger(b.signal_raw)||b.signal_raw < -32768||b.signal_raw>32767||!integer(b.sd_total,Number.MAX_SAFE_INTEGER)||!integer(b.sd_used,b.sd_total)||!integer(b.ota_state,255)||!integer(b.ota_percent,100)) return NextResponse.json({error:"Invalid health metrics"},{status:400});
 const {error:save}=await db.from("connect_device_health").upsert({device_id:d.id,signal_raw:b.signal_raw,sd_total:b.sd_total,sd_used:b.sd_used,ota_state:b.ota_state,ota_percent:b.ota_percent,firmware_version:b.version,pending:b.pending,free_heap:b.free_heap,uptime_seconds:b.uptime_seconds,received_at:new Date().toISOString()});
 if(save) throw save;
 return NextResponse.json({ok:true},{headers:{"Cache-Control":"no-store"}});
 } catch {return NextResponse.json({error:"Storage unavailable"},{status:503});}
}

import { CONNECT_COMPANY_ID } from "@/lib/connect/private-access";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const runtime = "nodejs";
const u64 = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]{0,19})$/.test(v) && (v.length < 20 || v <= "18446744073709551615");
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
 const raw=await req.text(); if(raw.length>8192) return NextResponse.json({error:"Too large"},{status:413});
 let b; try {b=JSON.parse(raw);} catch {return NextResponse.json({error:"Invalid JSON"},{status:400});}
 if(!b||!u64(b.boot_id)||!u64(b.sequence)||b.sequence==="0"||!u64(b.uptime_ms)||(b.utc_ms!=null&&!u64(b.utc_ms))||!Number.isInteger(b.record_type)||b.record_type<1||b.record_type>4||!b.payload||typeof b.payload!=="object"||Array.isArray(b.payload)||JSON.stringify(b.payload).length>2048) return NextResponse.json({error:"Invalid record"},{status:400});
 const {error:save}=await db.from("connect_records").upsert({device_id:d.id,boot_id:b.boot_id,sequence:b.sequence,record_type:b.record_type,uptime_ms:b.uptime_ms,utc_ms:b.utc_ms??null,payload:b.payload},{onConflict:"device_id,boot_id,sequence",ignoreDuplicates:true});
 if(save) throw save;
 const ack=JSON.stringify({ok:true,boot_id:b.boot_id,sequence:b.sequence});
 return new Response(ack,{status:200,headers:{"Content-Type":"application/json","Content-Length":String(Buffer.byteLength(ack)),"Cache-Control":"no-store"}});
 } catch {return NextResponse.json({error:"Storage unavailable"},{status:503});}
}

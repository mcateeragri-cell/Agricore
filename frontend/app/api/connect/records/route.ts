import { authenticateDevice } from "@/lib/connect/device-auth";
import { PayloadError, readPayload, u64 } from "@/lib/connect/ingestion";
import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(req: Request) {
 try {
 const {db,device:d}=await authenticateDevice(req);
 const b=await readPayload(req,8192);
 if(!b||!u64(b.boot_id)||!u64(b.sequence)||b.sequence==="0"||!u64(b.uptime_ms)||(b.utc_ms!=null&&!u64(b.utc_ms))||typeof b.record_type!=="number"||!Number.isInteger(b.record_type)||b.record_type<1||b.record_type>4||!b.payload||typeof b.payload!=="object"||Array.isArray(b.payload)||Buffer.byteLength(JSON.stringify(b.payload))>2048) return NextResponse.json({error:"Invalid record"},{status:400});
 const {error:save}=await db.from("connect_records").upsert({device_id:d.id,boot_id:b.boot_id,sequence:b.sequence,record_type:b.record_type,uptime_ms:b.uptime_ms,utc_ms:b.utc_ms??null,payload:b.payload},{onConflict:"device_id,boot_id,sequence",ignoreDuplicates:true});
 if(save) throw save;
 const ack=JSON.stringify({ok:true,boot_id:b.boot_id,sequence:b.sequence});
 return new Response(ack,{status:200,headers:{"Content-Type":"application/json","Content-Length":String(Buffer.byteLength(ack)),"Cache-Control":"no-store"}});
 } catch (error) {return NextResponse.json({error:error instanceof PayloadError?error.message:"Storage unavailable"},{status:error instanceof PayloadError?error.status:503,headers:{"Cache-Control":"no-store"}});}
}

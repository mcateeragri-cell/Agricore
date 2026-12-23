import { authenticateDevice } from "@/lib/connect/device-auth";
import { PayloadError, readPayload } from "@/lib/connect/ingestion";
import { NextResponse } from "next/server";
export const runtime = "nodejs";
const integer = (v: unknown, max: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;

export async function POST(req: Request) {
 try {
 const {db,device:d}=await authenticateDevice(req);
 const b=await readPayload(req,2048);
 if(!b||typeof b.version!=="string"||!/^[-.0-9A-Za-z]{1,40}$/.test(b.version)||!integer(b.pending,1000000)||!integer(b.free_heap,10000000)||!integer(b.uptime_seconds,4294967295)) return NextResponse.json({error:"Invalid health report"},{status:400});
 if(typeof b.signal_raw!=="number"||!Number.isInteger(b.signal_raw)||b.signal_raw < -32768||b.signal_raw>32767||!integer(b.sd_total,Number.MAX_SAFE_INTEGER)||!integer(b.sd_used,b.sd_total)||!integer(b.ota_state,255)||!integer(b.ota_percent,100)) return NextResponse.json({error:"Invalid health metrics"},{status:400});
 const {error:save}=await db.from("connect_device_health").upsert({device_id:d.id,signal_raw:b.signal_raw,sd_total:b.sd_total,sd_used:b.sd_used,ota_state:b.ota_state,ota_percent:b.ota_percent,firmware_version:b.version,pending:b.pending,free_heap:b.free_heap,uptime_seconds:b.uptime_seconds,received_at:new Date().toISOString()});
 if(save) throw save;
 return NextResponse.json({ok:true},{headers:{"Cache-Control":"no-store"}});
 } catch (error) {return NextResponse.json({error:error instanceof PayloadError?error.message:"Storage unavailable"},{status:error instanceof PayloadError?error.status:503,headers:{"Cache-Control":"no-store"}});}
}

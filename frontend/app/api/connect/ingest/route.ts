import { NextResponse } from 'next/server';
import { authenticateDevice } from '@/lib/connect/device-auth';
import { PayloadError, readPayload, telemetryRow } from '@/lib/connect/ingestion';
export const runtime = 'nodejs';
export async function POST(req: Request) {
  try {
    const {db,device} = await authenticateDevice(req);
    const row = telemetryRow(await readPayload(req,16000));
    const {error} = await db.from('connect_samples').upsert({...row,device_id:device.id},{onConflict:'device_id,recorded_at',ignoreDuplicates:true});
    if (error) throw error;
    return NextResponse.json({ok:true},{headers:{'Cache-Control':'no-store'}});
  } catch (error) {
    return NextResponse.json({error:error instanceof PayloadError?error.message:'Storage unavailable'},{status:error instanceof PayloadError?error.status:503,headers:{'Cache-Control':'no-store'}});
  }
}

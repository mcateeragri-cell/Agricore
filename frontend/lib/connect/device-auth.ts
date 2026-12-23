import 'server-only';
import { createHash } from 'node:crypto';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
import { CONNECT_COMPANY_ID } from '@/lib/connect/private-access';
import { PayloadError } from '@/lib/connect/ingestion';
export async function authenticateDevice(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) throw new PayloadError('Unauthorized',401);
  const db = createSupabaseAdmin();
  const {data:device,error} = await db.from('connect_devices').select('id,company_id,machine_id').eq('company_id',CONNECT_COMPANY_ID).eq('token_hash',createHash('sha256').update(token).digest('hex')).eq('enabled',true).maybeSingle();
  if (error) throw error;
  if (!device) throw new PayloadError('Unauthorized',401);
  const {data:machine,error:machineError} = await db.from('machines').select('id').eq('id',device.machine_id).eq('company_id',device.company_id).maybeSingle();
  if (machineError) throw machineError;
  if (!machine) throw new PayloadError('Unauthorized',401);
  return {db,device};
}

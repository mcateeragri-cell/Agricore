import { NextResponse } from 'next/server';
import { connectAccess } from '@/lib/connect/access';
export const dynamic = 'force-dynamic';
export async function GET() {
  const headers = {'Cache-Control':'no-store'};
  try {
    const c = await connectAccess();
    if (!c) return NextResponse.json({error:'Access denied'},{status:403,headers});
    const devices: { id: string; machine_id: string; enabled: boolean }[] = [];
    for (let i=0;i<c.machines.length;i+=100) {
      const result = await c.db.from('connect_devices').select('id,machine_id,enabled').eq('company_id',c.auth.companyId).in('machine_id',c.machines.slice(i,i+100).map(m=>m.id));
      if (result.error) throw result.error;
      devices.push(...(result.data ?? []));
    }
    const health: { device_id: string; received_at: string; firmware_version: string | null; pending: number | null; signal_raw: number | null; sd_total: number | null; sd_used: number | null }[] = [];
    for (let i=0;i<devices.length;i+=100) {
      const result = await c.db.from('connect_device_health').select('device_id,received_at,firmware_version,pending,signal_raw,sd_total,sd_used').in('device_id',devices.slice(i,i+100).map(d=>d.id));
      if (result.error) throw result.error;
      health.push(...(result.data ?? []));
    }
    return NextResponse.json({canManage:['company_admin','administrator'].includes(c.auth.role),limited:c.machines.length>=1000, machines:c.machines.map(m=>{const device=devices.find(d=>d.machine_id===m.id);return {id:m.id,make:m.make,model:m.model,device:device??null,health:health.find(h=>h.device_id===device?.id)??null};})},{headers});
  } catch {return NextResponse.json({error:'Device register unavailable'},{status:503,headers});}
}

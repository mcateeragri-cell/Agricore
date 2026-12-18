import { isConnectCompany } from "@/lib/connect/private-access";
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { createSupabaseAdmin } from '@/lib/payments/supabase-admin';
export const dynamic = 'force-dynamic';
const reply = (data: unknown, status=200) => NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(req: NextRequest) {
 const auth=await createSupabaseServerClient();
 const {data:{user},error}=await auth.auth.getUser();
 if(error||!user?.email||!user.email_confirmed_at) return reply({error:'Sign in required'},401);
 const id=req.nextUrl.searchParams.get('provider')||'';
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return reply({error:'Invalid provider'},400);
 const db=createSupabaseAdmin();
 const member=await db.from('customer_portal_members').select('company_id,customer_id').eq('id',id).eq('user_id',user.id).eq('email',user.email.trim().toLowerCase()).eq('enabled',true).maybeSingle();
 if(member.error) return reply({error:'Unable to verify access'},500);
 if(!member.data) return reply({error:'Access unavailable'},403);
 const {company_id:c,customer_id:k}=member.data;
 const [setting,company,customer]=await Promise.all([
 db.from('customer_portal_settings').select('enabled').eq('company_id',c).maybeSingle(),
 db.from('companies').select('is_active').eq('id',c).maybeSingle(),
 db.from('customers').select('id').eq('company_id',c).eq('id',k).maybeSingle()]);
 if(setting.error||company.error||customer.error) return reply({error:'Unable to verify access'},500);
 if(!setting.data?.enabled||!company.data?.is_active||!customer.data) return reply({error:'Access unavailable'},403);
 const [machines,jobs]=await Promise.all([
 db.from('machines').select('id,make,model,machine_type,year,registration,serial_number,hours,connect_utilisation_customer_id').eq('company_id',c).eq('customer_id',k).order('make').limit(500),
 db.from('jobs').select('id,machine_id,job_number,status,opened_date').eq('company_id',c).eq('customer_id',k).order('created_at',{ascending:false}).limit(500)]);
 if(machines.error||jobs.error) return reply({error:'Unable to load fleet'},500);
 const ids=(machines.data??[]).map(m=>m.id);
 let services: {machine_id:string;name:string;dueHours:number|null;dueDate:string|null}[]=[];
 if(ids.length){
 const [assignments,programmes]=await Promise.all([
 db.from('machine_service_programmes').select('machine_id,programme_id,last_service_hours,last_service_date').eq('company_id',c).eq('active',true).in('machine_id',ids).limit(1000),
 db.from('service_programmes').select('id,name,interval_hours,interval_months').eq('company_id',c).eq('active',true).limit(1000)]);
 if(assignments.error||programmes.error) return reply({error:'Unable to load service schedules'},500);
 services=(assignments.data??[]).flatMap(a=>{const p=programmes.data?.find(x=>x.id===a.programme_id);if(!p)return [];let dueDate:string|null=null;if(a.last_service_date&&p.interval_months>0){const d=new Date(a.last_service_date+'T12:00:00Z');if(!isNaN(d.getTime())){const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+p.interval_months);const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,end));dueDate=d.toISOString().slice(0,10);}}return [{machine_id:a.machine_id,name:p.name,dueHours:a.last_service_hours!=null&&p.interval_hours>0?Number(a.last_service_hours)+Number(p.interval_hours):null,dueDate}];});
 }
 const fleet=await Promise.all((machines.data??[]).map(async m=>{const {connect_utilisation_customer_id,...safe}=m;if(!isConnectCompany(c))return safe;const d=await db.from('connect_devices').select('id').eq('company_id',c).eq('machine_id',m.id).eq('enabled',true).maybeSingle();if(d.error||!d.data)return safe;const [latest,raw,gps]=await Promise.all([db.from('connect_latest').select('recorded_at,latitude,longitude,rpm,engine_hours,fuel_percent,adblue_percent,speed_kph,networks').eq('device_id',d.data.id).maybeSingle(),db.from('connect_records').select('payload,utc_ms').eq('device_id',d.data.id).eq('record_type',1).order('received_at',{ascending:false}).limit(20),db.from('connect_records').select('payload,utc_ms').eq('device_id',d.data.id).eq('record_type',4).order('received_at',{ascending:false}).limit(20)]);const newest=(rows:typeof raw.data)=>rows?.filter(r=>r.utc_ms&&Number(r.utc_ms)>=1704067200000&&Number(r.utc_ms)<=Date.now()+60000).sort((a,b)=>Number(b.utc_ms)-Number(a.utc_ms))[0];const t=newest(raw.data),g=newest(gps.data);const old=latest.data;const useRaw=t&&Number(t.utc_ms)>Date.parse(old?.recorded_at??'1970-01-01');const val=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;const sample=useRaw?t.payload:old;const time=useRaw?new Date(Number(t.utc_ms)).toISOString():old?.recorded_at??null;const useGps=!!g&&Number(g.utc_ms)>Date.parse(old?.recorded_at??'1970-01-01');
const pos=useGps?g?.payload:old;
const gpsTime=useGps&&g?new Date(Number(g.utc_ms)).toISOString():old?.recorded_at??null;
const simulated=t?.payload?.simulated===true||g?.payload?.simulated===true||(Array.isArray(old?.networks)&&old.networks.some((n:any)=>n?.state==='simulated'));let utilisation=null;
if(connect_utilisation_customer_id===k){
 const end=Math.floor(Date.now()/60000)*60000;
 const totals={moving:0,stationary:0,observed:0};
 let complete=false;
 let count=0;
 for(let offset=0;offset<2000;offset+=500){
  const r=await db.from('connect_telemetry_1m')
   .select('moving_seconds,stationary_seconds,observed_seconds')
   .eq('device_id',d.data.id)
   .gte('bucket_start',new Date(end-86400000).toISOString())
   .lt('bucket_start',new Date(end).toISOString())
   .order('bucket_start',{ascending:true})
   .range(offset,offset+499);
  if(r.error||!r.data)break;
  for(const b of r.data){
   totals.moving+=Number(b.moving_seconds??0);
   totals.stationary+=Number(b.stationary_seconds??0);
   totals.observed+=Number(b.observed_seconds??0);
  }
  count+=r.data.length;
  if(r.data.length<500){complete=true;break;}
 }
 if(complete&&count>0&&count<=1440)utilisation=totals;
}return {...safe,connect:{recorded_at:time,gps_recorded_at:gpsTime,simulated,rpm:val(sample?.rpm),speed_kph:val(sample?.speed_kph),engine_hours:val(sample?.engine_hours),fuel_percent:val(sample?.fuel_percent),adblue_percent:val(sample?.adblue_percent),latitude:val(pos?.latitude),longitude:val(pos?.longitude),utilisation}};}));
 return reply({machines:fleet,jobs:(jobs.data??[]).filter(j=>!j.machine_id||ids.includes(j.machine_id)),services});
}

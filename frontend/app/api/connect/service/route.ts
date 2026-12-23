import {NextResponse} from 'next/server';
import {connectAccess} from '@/lib/connect/access';
import {observedHours,serviceObservation} from '@/lib/connect/service';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const headers={'Cache-Control':'no-store'};
 try{
 const c=await connectAccess();if(!c)return NextResponse.json({error:'Denied'},{status:403,headers});
 const id=new URL(req.url).searchParams.get('machine');if(!c.machines.some(m=>m.id===id))return NextResponse.json({error:'Not found'},{status:404,headers});
 const [m,p,d]=await Promise.all([
 c.db.from('machines').select('customer_id').eq('company_id',c.auth.companyId).eq('id',id).single(),
 c.db.from('connect_service_status').select('assignment_id,service_name,current_hours,next_service_hours,next_service_date,warning_hours,service_status').eq('company_id',c.auth.companyId).eq('machine_id',id).limit(101),
 c.db.from('connect_devices').select('id,enabled').eq('company_id',c.auth.companyId).eq('machine_id',id).maybeSingle()]);
 if(m.error||p.error||d.error||!m.data)throw Error();
 const device=d.data;const s=device?.enabled?await c.db.from('connect_latest').select('engine_hours,recorded_at,networks').eq('device_id',device.id).maybeSingle():{data:null,error:null};
 if(s.error)throw Error();
 const programmes=(p.data??[]).slice(0,100).map((row:{assignment_id:string;service_name:string;current_hours:number|null;next_service_hours:number|null;next_service_date:string|null;warning_hours:number|null;service_status:string})=>{const hours=observedHours(s.data,row.current_hours);return {...row,observedHours:hours,observation:serviceObservation(row.next_service_hours,hours,row.warning_hours)};});
 return NextResponse.json({customerId:m.data.customer_id,programmes,limited:(p.data??[]).length>100},{headers});
 }catch{return NextResponse.json({error:'Service information unavailable'},{status:503,headers});}
}

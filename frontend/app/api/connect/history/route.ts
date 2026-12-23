import {NextResponse} from 'next/server';
import {connectAccess} from '@/lib/connect/access';
import {chronological,type HistoryRow} from '@/lib/connect/history';
export const dynamic='force-dynamic';
export async function GET(req:Request){
 const headers={'Cache-Control':'no-store'};
 try {
 const c=await connectAccess(); if(!c)return NextResponse.json({error:'Denied'},{status:403,headers});
 const id=new URL(req.url).searchParams.get('machine'); if(!c.machines.some(m=>m.id===id))return NextResponse.json({error:'Not found'},{status:404,headers});
 const d=await c.db.from('connect_devices').select('id').eq('company_id',c.auth.companyId).eq('machine_id',id).maybeSingle(); if(d.error)throw d.error;
 if(!d.data)return NextResponse.json({telemetry:[],gps:[],events:[],limited:false},{headers});
 const deviceId=d.data.id;
 const results=await Promise.all([1,4,2].map(type=>c.db.from('connect_records').select('boot_id,sequence,utc_ms,received_at,payload').eq('device_id',deviceId).eq('record_type',type).order('received_at',{ascending:false}).limit(500)));
 if(results.some(r=>r.error))throw Error('History unavailable');
 const rows=results.map(r=>(r.data??[]) as HistoryRow[]);
 return NextResponse.json({telemetry:chronological(rows[0]),gps:chronological(rows[1]),events:rows[2],limited:rows.some(r=>r.length===500),unknownTime:rows[0].length-chronological(rows[0]).length+rows[1].length-chronological(rows[1]).length},{headers});
 }catch{return NextResponse.json({error:'History unavailable'},{status:503,headers});}
}

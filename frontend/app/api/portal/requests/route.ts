import { NextRequest } from 'next/server';
import { access,reply } from '../finance/access';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(req:NextRequest){
 const a=await access(req.nextUrl.searchParams.get('provider')||'');if(!a.ok)return a.response;
 const r=await a.db.from('customer_service_requests').select('id,machine_id,kind,priority,description,hours,preferred_date,appointment_date,status,created_at').eq('company_id',a.c).eq('customer_id',a.k).order('created_at',{ascending:false}).limit(100);
 return r.error?reply({error:'Unable to load requests'},500):reply({requests:r.data});
}
export async function POST(req:NextRequest){
 if(req.headers.get('origin')!==req.nextUrl.origin)return reply({error:'Invalid origin'},403);
 if(Number(req.headers.get('content-length')||0)>6000000)return reply({error:'File too large'},413);
 const f=await req.formData().catch(()=>null);if(!f)return reply({error:'Invalid request'},400);
 const a=await access(String(f.get('provider')||''));if(!a.ok)return a.response;
 const machine=String(f.get('machine')||''),kind=String(f.get('kind')),priority=String(f.get('priority')),description=String(f.get('description')||'').trim(),date=String(f.get('date')||''),rawHours=String(f.get('hours')||''),hours=rawHours===''?null:Number(rawHours);
 if(!/^[0-9a-f-]{36}$/i.test(machine)||!['breakdown','service','repair'].includes(kind)||!['normal','high','urgent'].includes(priority)||!description||description.length>4000||(hours!==null&&(!Number.isFinite(hours)||hours<0||hours>1000000))||(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date)))return reply({error:'Check request details'},400);
 const m=await a.db.from('machines').select('id,branch_id').eq('id',machine).eq('company_id',a.c).eq('customer_id',a.k).maybeSingle();if(m.error||!m.data)return reply({error:'Machine unavailable'},404);
 const id=crypto.randomUUID();let path:string|null=null;const photo=f.get('photo');
 if(photo instanceof File&&photo.size){if(photo.size>5242880||!['image/jpeg','image/png','image/webp'].includes(photo.type))return reply({error:'Choose a JPEG, PNG or WebP under 5 MB'},400);const bytes=new Uint8Array(await photo.arrayBuffer());const valid=photo.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:photo.type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';if(!valid)return reply({error:'Invalid image'},400);path=`${a.c}/${id}/${crypto.randomUUID()}`;const upload=await a.db.storage.from('customer-request-photos').upload(path,bytes,{contentType:photo.type});if(upload.error)return reply({error:'Photo upload failed'},500);}
 const r=await a.db.from('customer_service_requests').insert({id,company_id:a.c,customer_id:a.k,member_id:a.provider,machine_id:machine,branch_id:m.data.branch_id,kind,priority,description,hours,preferred_date:date||null,photo_path:path});
 if(r.error){if(path)await a.db.storage.from('customer-request-photos').remove([path]);return reply({error:'Unable to submit request'},500);}return reply({ok:true,id});
}

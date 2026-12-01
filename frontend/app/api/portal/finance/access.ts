import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const denied=(data:unknown,status:number)=>({ok:false as const,response:reply(data,status)});
export async function access(provider:string){
 const auth=await createSupabaseServerClient();
 const {data:{user},error}=await auth.auth.getUser();
 if(error||!user?.email||!user.email_confirmed_at) return denied({error:'Sign in required'},401);
 const id=provider;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return denied({error:'Invalid provider'},400);
 const db=createSupabaseAdmin();
 const member=await db.from('customer_portal_members').select('company_id,customer_id').eq('id',id).eq('user_id',user.id).eq('email',user.email.trim().toLowerCase()).eq('enabled',true).maybeSingle();
 if(member.error) return denied({error:'Unable to verify access'},500);
 if(!member.data) return denied({error:'Access unavailable'},403);
 const {company_id:c,customer_id:k}=member.data;
 const [setting,company,customer]=await Promise.all([
 db.from('customer_portal_settings').select('enabled').eq('company_id',c).maybeSingle(),
 db.from('companies').select('is_active').eq('id',c).maybeSingle(),
 db.from('customers').select('id').eq('company_id',c).eq('id',k).maybeSingle()]);
 if(setting.error||company.error||customer.error) return denied({error:'Unable to verify access'},500);
 if(!setting.data?.enabled||!company.data?.is_active||!customer.data) return denied({error:'Access unavailable'},403);
 return {ok:true as const,db,c,k,user,provider:id};
}

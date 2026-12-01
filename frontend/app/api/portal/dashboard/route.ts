import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(){
 const auth=await createSupabaseServerClient();
 const {data:{user},error}=await auth.auth.getUser();
 if(error || !user || !user.email || !user.email_confirmed_at) return reply({error:"Verified sign-in required"},401);
 const admin=createSupabaseAdmin();
 const email=user.email.trim().toLowerCase();
 const rows=await admin.from("customer_portal_members").select("id,company_id,customer_id,user_id,expires_at").eq("email",email).eq("enabled",true);
 if(rows.error) return reply({error:"Unable to load portal"},500);
 const providers=[];
 for(const row of rows.data??[]){
  if(row.user_id && row.user_id!==user.id) continue;
  if(!row.user_id && Date.parse(row.expires_at)<=Date.now()) continue;
  const [setting,company,customer,brand]=await Promise.all([
   admin.from("customer_portal_settings").select("enabled").eq("company_id",row.company_id).maybeSingle(),
   admin.from("companies").select("company_name,is_active").eq("id",row.company_id).maybeSingle(),
   admin.from("customers").select("business_name,contact_name").eq("id",row.customer_id).eq("company_id",row.company_id).maybeSingle(),
   admin.from("company_settings").select("company_name,primary_colour,logo_path,phone,email").eq("company_id",row.company_id).maybeSingle()
  ]);
  if(setting.error||company.error||customer.error||brand.error) return reply({error:"Unable to load portal"},500);
  if(!setting.data?.enabled||!company.data?.is_active||!customer.data) continue;
  if(!row.user_id){
   const claim=await admin.from("customer_portal_members").update({user_id:user.id}).eq("id",row.id).eq("email",email).eq("enabled",true).is("user_id",null).gt("expires_at",new Date().toISOString()).select("id").maybeSingle();
   if(claim.error) return reply({error:"Unable to activate invitation"},500);
   if(!claim.data) continue;
  }
  let logoUrl:string|null=null;
  const path=brand.data?.logo_path;
  if(typeof path==="string" && path.startsWith(`${row.company_id}/`)){
   const signed=await admin.storage.from("company-branding").createSignedUrl(path,300);
   logoUrl=signed.data?.signedUrl??null;
  }
  providers.push({id:row.id,name:brand.data?.company_name||company.data.company_name,customer:customer.data.business_name||customer.data.contact_name,colour:brand.data?.primary_colour,phone:brand.data?.phone,email:brand.data?.email,logoUrl});
 }
 return reply({providers});
}

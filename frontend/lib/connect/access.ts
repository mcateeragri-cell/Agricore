import { isConnectCompany } from "@/lib/connect/private-access";
import "server-only";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
export async function connectAccess() {
 const auth = await getAuthenticatedUserContext();
 if (!auth || !isConnectCompany(auth.companyId) || !["company_admin","administrator","service_manager"].includes(auth.role) || auth.operationsScope === "own_jobs") return null;
 const db = createSupabaseAdmin();
 let query = db.from("machines").select("id,make,model,machine_type,branch_id,hours").eq("company_id",auth.companyId);
 if(auth.activeBranchId) { if(auth.operationsScope !== "company" && !auth.accessibleOperationalBranchIds.includes(auth.activeBranchId)) return null; query=query.eq("branch_id",auth.activeBranchId); }
 else if(auth.operationsScope !== "company") { if(!auth.accessibleOperationalBranchIds.length) return null; query=query.in("branch_id",auth.accessibleOperationalBranchIds); }
 const {data,error}=await query.order("make").limit(1000); if(error) throw Error(error.message);
 return {auth,db,machines:data??[]};
}

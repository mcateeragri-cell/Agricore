import { requireApiModule } from "@/lib/modules/api-access";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/require-permission";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { readAllRows } from "@/lib/stock/read-all";
export const dynamic="force-dynamic";
export async function GET(){
 const moduleGate=await requireApiModule("stock");
 if(moduleGate)return moduleGate;
 try{
  const auth=await requirePermission(["stock.view","stock.manage"],{mode:"any"});
  const admin=createSupabaseAdmin();
  const ids=auth.activeBranchId?[auth.activeBranchId]:auth.accessibleOperationalBranchIds;
  if(!ids.length)return NextResponse.json({error:"No authorised stock depot is available."},{status:403});
  const [items,balances,branches]=await Promise.all([
    readAllRows((from,to)=>admin.from("stock_items").select("id,part_number,description,category,manufacturer,supplier,unit_cost,unit_price,barcode,notes,active,created_at,updated_at").eq("company_id",auth.companyId).eq("active",true).order("id").range(from,to)),
    readAllRows((from,to)=>admin.from("stock_branch_balances").select("id,stock_item_id,branch_id,quantity_in_stock,quantity_reserved,minimum_stock,reorder_level,location").eq("company_id",auth.companyId).in("branch_id",ids).order("id").range(from,to)),
    readAllRows((from,to)=>admin.from("company_branches").select("id,code,name").eq("company_id",auth.companyId).in("id",ids).order("id").range(from,to)),
  ]);
  const branchMap=new Map(branches.map(b=>[String(b.id),b]));
  const byItem=new Map<string,typeof balances>();
  for(const b of balances){const key=String(b.stock_item_id);const arr=byItem.get(key)||[];arr.push(b);byItem.set(key,arr);}
  const rows=items.map(item=>{
   const bs=byItem.get(String(item.id))||[];
   const qty=bs.reduce((s,b)=>s+Number(b.quantity_in_stock||0),0);
   const min=auth.activeBranchId?Number(bs[0]?.minimum_stock||0):bs.reduce((s,b)=>s+Number(b.minimum_stock||0),0);
   return {...item,quantity_in_stock:qty,minimum_stock:min,location:auth.activeBranchId?(bs[0]?.location??null):null,branch_balances:bs.map(b=>({...b,branch:branchMap.get(String(b.branch_id))||null}))};
  }).sort((a,b)=>String(a.description).localeCompare(String(b.description)));
  return NextResponse.json({items:rows,activeBranchId:auth.activeBranchId,branchIds:ids,activeBranchName:auth.activeBranchId?branchMap.get(auth.activeBranchId)?.name??null:null},{headers:{"Cache-Control":"private, no-store"}});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Unable to load depot stock."},{status:500})}
}

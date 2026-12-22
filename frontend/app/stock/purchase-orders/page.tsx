"use client";
import Link from "next/link";
import { useCallback,useEffect,useMemo,useState } from "react";
import { ArrowRight,Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { loadClientBranchContext,operationalBranchIds } from "@/lib/branches/client";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import StockProNav from "@/Components/stock/StockProNav";
import {RegisterControls,RegisterPager,registerControl} from "@/Components/ui/RegisterControls";
import {useRegionalFormatters} from "@/lib/client/use-regional-formatters";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
import {dateOnlyLocal,matchesRegisterSearch,pageWindow} from "@/lib/commercial/worklist";
import {purchaseMatchesView,purchaseViews,type PurchaseView} from "@/lib/stock/worklist";
type PO={id:string;order_number:string;supplier_name:string;status:string;order_date:string;expected_date:string|null;total:number;branch_id:string;created_at:string};
const statusStyle:Record<string,string>={draft:"bg-slate-100 text-slate-700",ordered:"bg-blue-100 text-blue-800",part_received:"bg-amber-100 text-amber-800",received:"bg-emerald-100 text-emerald-800",cancelled:"bg-slate-100 text-slate-700"};
export default function PurchaseOrdersPage(){
 const {money,date}=useRegionalFormatters();const {userState}=useNavigationUser();
 const [rows,setRows]=useState<PO[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[search,setSearch]=useState(""),[view,setView]=useState<PurchaseView>("open"),[sort,setSort]=useState("newest"),[page,setPage]=useState(1),[size,setSize]=useState(25),[total,setTotal]=useState<number|null>(null),[branchId,setBranchId]=useState<string|null>(null);
 const canManage=userState.permissions.includes("stock.manage")||["company_admin","administrator"].includes(userState.role??"")||["super_admin","platform_admin"].includes(userState.platformRole??"");
 const today=dateOnlyLocal();
 const load=useCallback(async()=>{setLoading(true);setError("");try{const ctx=await loadClientBranchContext();const ids=operationalBranchIds(ctx);if(!ids.length)throw new Error("No authorised depot is available.");setBranchId(ctx.activeBranchId);
 const {data,error,count}=await supabase.from("purchase_orders").select("id,order_number,supplier_name,status,order_date,expected_date,total,branch_id,created_at",{count:"exact"}).eq("company_id",ctx.companyId).in("branch_id",ids).order("created_at",{ascending:false}).order("id",{ascending:false});if(error)throw new Error(error.message);setRows((data??[]) as PO[]);setTotal(count);setPage(1);}catch(e){setRows([]);setTotal(null);setBranchId(null);setError(e instanceof Error?e.message:"Unable to load orders.");}finally{setLoading(false);}},[]);
 useEffect(()=>{void load()},[load]);
 const filtered=useMemo(()=>{const r=rows.filter(row=>purchaseMatchesView(row,view,today)&&matchesRegisterSearch(search,[row.order_number,row.supplier_name,row.status]));if(sort==="due")return r.sort((a,b)=>(a.expected_date??"9999").localeCompare(b.expected_date??"9999"));if(sort==="oldest")return r.reverse();if(sort==="supplier")return r.sort((a,b)=>String(a.supplier_name??"").localeCompare(String(b.supplier_name??"")));return r;},[rows,view,today,search,sort]);
 const views=purchaseViews.map(v=>({...v,count:rows.filter(row=>purchaseMatchesView(row,v.value,today)).length}));
 const count=(v:PurchaseView)=>views.find(row=>row.value===v)?.count??0;
 const openValue=rows.filter(r=>purchaseMatchesView(r,"open",today)).reduce((sum,r)=>sum+Number(r.total??0),0);
 const current=pageWindow(filtered,page,size);
 const depot=(id:string)=>userState.branches.find(b=>b.id===id)?.name??"Depot";
 function select(v:PurchaseView){setView(v);setPage(1);}
 return <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
  <WorkspaceHeader title="Purchase orders" eyebrow={branchId?depot(branchId):"All authorised depots"} description="Keep track of orders awaiting delivery and items that are late." actions={canManage&&branchId?<Link href="/stock/purchase-orders/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white"><Plus size={18}/> New purchase order</Link>:undefined}/>
  <StockProNav/>{error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {!loading&&!error&&total!==null&&total>rows.length&&<p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Showing newest {rows.length} of {total} authorised orders. Figures and search apply to loaded records only.</p>}
  {!loading&&!error&&!branchId&&canManage&&<p className="text-xs text-[var(--text-secondary)]">Select a specific depot to create a purchase order.</p>}
  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
   {([{label:"Open orders",value:count("open"),view:"open"},{label:"Late deliveries",value:count("late"),view:"late"},{label:"Received orders",value:count("received"),view:"received"},{label:"Open order original value",value:money(openValue),view:"open"}] as const).map(m=><button type="button" key={m.label} onClick={()=>{select(m.view);if(m.view==="late")setSort("due");}} aria-pressed={view===m.view} className={`rounded-xl border bg-[var(--surface-raised)] p-4 text-left hover:bg-[var(--surface-muted)] ${view===m.view?"border-emerald-600 ring-1 ring-emerald-600":"border-[var(--border)]"}`}><p className="text-xs font-semibold text-[var(--text-secondary)]">{m.label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{loading||error?"–":m.value}</p></button>)}
  </div>
  <section aria-label="Purchase order register" className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm"><RegisterControls views={views} selected={view} onView={select} search={search} onSearch={v=>{setSearch(v);setPage(1);}} loading={loading} onRefresh={()=>void load()} placeholder="Order number or supplier"><select aria-label="Sort purchase orders" className={registerControl} value={sort} onChange={e=>{setSort(e.target.value);setPage(1)}}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="due">Expected date</option><option value="supplier">Supplier A–Z</option></select><button type="button" className={registerControl} onClick={()=>{setSearch("");setSort("newest");select("all");}}>Clear</button></RegisterControls>
  {loading?<p className="p-12 text-center text-[var(--text-secondary)]">Loading purchase orders…</p>:!current.rows.length?<p className="p-12 text-center text-[var(--text-secondary)]">{error?"Orders unavailable.":"No matching orders."}</p>:<>
   <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.8fr)_24px] gap-3 bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] xl:grid"><span>Order / status</span><span>Supplier / depot</span><span>Order / expected date</span><span>Original total</span><span/></div>
   <ul className="divide-y divide-[var(--border)]">{current.rows.map(row=><li key={row.id}><Link href={`/stock/purchase-orders/${row.id}`} prefetch={false} className="grid gap-2 px-4 py-3.5 text-sm hover:bg-[var(--surface-muted)] sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.8fr)_24px] xl:items-center xl:gap-3"><div><p className="font-bold">{row.order_number}</p><span className={`mt-1 inline-flex rounded-md px-2 py-1 text-xs font-semibold ${statusStyle[row.status]??statusStyle.draft}`}>{row.status.replaceAll("_"," ")}</span></div><div><p className="font-semibold">{row.supplier_name}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{depot(row.branch_id)}</p></div><div><p>{date(row.order_date)}</p><p className={`mt-1 text-xs ${purchaseMatchesView(row,"late",today)?"font-bold text-red-700 dark:text-red-300":"text-[var(--text-secondary)]"}`}>{purchaseMatchesView(row,"late",today)?"Late · ":"Expected "}{row.expected_date?date(row.expected_date):"Not set"}</p></div><p className="font-bold tabular-nums">{money(row.total)}</p><ArrowRight size={17} className="hidden text-[var(--text-muted)] xl:block"/></Link></li>)}</ul><RegisterPager page={current.currentPage} pages={current.pages} first={current.first} last={current.last} count={filtered.length} size={size} onPage={setPage} onSize={n=>{setSize(n);setPage(1);}}/>
  </>}
  </section>
 </main>
}

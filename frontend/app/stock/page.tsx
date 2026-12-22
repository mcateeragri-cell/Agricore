"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import StockProNav from "@/Components/stock/StockProNav";
import { RegisterControls, RegisterPager, registerControl } from "@/Components/ui/RegisterControls";
import { useRegionalFormatters } from "@/lib/client/use-regional-formatters";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { matchesRegisterSearch, pageWindow } from "@/lib/commercial/worklist";
import { availability, matchesStockView, stockViews, type DepotBalance, type StockView } from "@/lib/stock/worklist";

type StockItem={id:string;part_number:string|null;description:string;category:string|null;manufacturer:string|null;supplier:string|null;unit_cost:number;unit_price:number;location:string|null;barcode:string|null;branch_balances:DepotBalance[]};
const quantity=(value:number)=>value.toLocaleString("en-GB",{maximumFractionDigits:3});
const statusStyle:Record<string,string>={in_stock:"bg-emerald-100 text-emerald-800",low_stock:"bg-amber-100 text-amber-800",out_of_stock:"bg-red-100 text-red-800",not_stocked:"bg-slate-100 text-slate-700",unknown:"bg-amber-100 text-amber-800"};
export default function StockPage(){
 const {userState}=useNavigationUser();const {money}=useRegionalFormatters();
 const canManage=userState.permissions.includes("stock.manage")||["company_admin","administrator"].includes(userState.role??"")||["super_admin","platform_admin"].includes(userState.platformRole??"");
 const [items,setItems]=useState<StockItem[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[branchId,setBranchId]=useState<string|null>(null),[branchName,setBranchName]=useState("");
 const [search,setSearch]=useState(""),[view,setView]=useState<StockView>("all"),[category,setCategory]=useState("all"),[manufacturer,setManufacturer]=useState("all"),[supplier,setSupplier]=useState("all"),[sort,setSort]=useState("name"),[page,setPage]=useState(1),[size,setSize]=useState(25);
 const load=useCallback(async()=>{setLoading(true);setError("");try{const response=await fetch("/api/stock/inventory",{cache:"no-store"});const body=await response.json();if(!response.ok)throw new Error(body.error??"Unable to load inventory.");setItems(body.items??[]);setBranchId(body.activeBranchId??null);setBranchName(body.activeBranchName??"");setPage(1);}catch(e){setItems([]);setBranchId(null);setBranchName("");setError(e instanceof Error?e.message:"Unable to load inventory.");}finally{setLoading(false);}},[]);
 useEffect(()=>{void load();},[load]);
 const rows=useMemo(()=>items.map(item=>({...item,balance:availability(item.branch_balances??[])})),[items]);
 const options=(key:"category"|"manufacturer"|"supplier")=>Array.from(new Set(rows.map(row=>row[key]?.trim()).filter((value):value is string=>Boolean(value)))).sort((a,b)=>a.localeCompare(b));
 const counts=stockViews.map(v=>({...v,count:rows.filter(row=>matchesStockView(row.balance.status,v.value)).length}));
 const filtered=useMemo(()=>{
  const result=rows.filter(row=>matchesStockView(row.balance.status,view)&&matchesRegisterSearch(search,[row.part_number,row.description,row.category,row.manufacturer,row.supplier,row.location,row.barcode])&&(category==="all"||row.category?.trim()===category)&&(manufacturer==="all"||row.manufacturer?.trim()===manufacturer)&&(supplier==="all"||row.supplier?.trim()===supplier));
  if(sort==="available")return result.sort((a,b)=>a.balance.available-b.balance.available||a.description.localeCompare(b.description));
  if(sort==="gap")return result.sort((a,b)=>b.balance.gap-a.balance.gap||a.description.localeCompare(b.description));
  return result.sort((a,b)=>a.description.localeCompare(b.description));
 },[rows,view,search,category,manufacturer,supplier,sort]);
 const current=pageWindow(filtered,page,size);
 const known=rows.filter(row=>row.balance.status!=="unknown");
 const cost=known.reduce((sum,row)=>sum+row.balance.onHand*Number(row.unit_cost??0),0),retail=known.reduce((sum,row)=>sum+row.balance.onHand*Number(row.unit_price??0),0);
 const count=(v:StockView)=>counts.find(row=>row.value===v)?.count??0;
 function select(v:StockView){setView(v);setPage(1);}
 function clear(){setSearch("");setCategory("all");setManufacturer("all");setSupplier("all");setSort("name");select("all");}
 return <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
  <WorkspaceHeader title="Stock" eyebrow={loading?"Inventory":branchName||"All authorised depots"} description="Find parts, check available quantities and review replenishment." actions={canManage?<Link href="/stock/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white"><Plus size={18}/> New stock item</Link>:undefined}/>
  <StockProNav/>
  {error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
   {([{label:"Catalogue items",value:count("all"),view:"all"},{label:"Review replenishment",value:count("reorder"),view:"reorder"},{label:"None available",value:count("out_of_stock"),view:"out_of_stock"}] as const).map(m=><button type="button" key={m.view} aria-pressed={view===m.view} onClick={()=>select(m.view)} className={`rounded-xl border bg-[var(--surface-raised)] p-4 text-left hover:bg-[var(--surface-muted)] ${view===m.view?"border-emerald-600 ring-1 ring-emerald-600":"border-[var(--border)]"}`}><p className="text-xs font-semibold text-[var(--text-secondary)]">{m.label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{loading||error?"–":m.value}</p></button>)}
   {[["On-hand stock cost",cost],["On-hand retail value",retail]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-4"><p className="text-xs font-semibold text-[var(--text-secondary)]">{label}</p><p className="mt-2 text-xl font-bold tabular-nums">{loading||error?"–":money(Number(value))}</p></div>)}
  </div>
  {!loading&&!error&&<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]"><span>Available = on hand minus reserved. Stock values use on-hand quantities.{branchId?"":" All-depot totals can hide a shortage at an individual depot."}</span>{canManage&&branchId&&<Link href="/stock/purchase-orders/new" className="font-semibold underline">New purchase order</Link>}</div>}
  {view==="reorder"&&<p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Review existing purchase orders before buying. The minimum-stock gap is not an order recommendation and does not account for incoming deliveries.{!branchId?" Select a specific depot before preparing an order.":""}</p>}
  {!loading&&!error&&count("unknown")>0&&<p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Some balances are unavailable; stock values exclude those records. Investigate them before ordering.</p>}
  <section aria-label="Inventory register" className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm">
   <RegisterControls views={counts} selected={view} onView={select} search={search} onSearch={v=>{setSearch(v);setPage(1);}} loading={loading} onRefresh={()=>void load()} placeholder="Part number, description, supplier or barcode">
    <select aria-label="Sort stock" className={registerControl} value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="name">Description A–Z</option><option value="available">Lowest available</option><option value="gap">Largest minimum gap</option></select>
    <button type="button" onClick={clear} className={registerControl}>Clear</button>
   </RegisterControls>
   <div className="flex flex-wrap gap-2 border-b border-[var(--border)] px-3 pb-3 pt-2">
    {([{label:"Category",key:"category",value:category,set:setCategory},{label:"Manufacturer",key:"manufacturer",value:manufacturer,set:setManufacturer},{label:"Supplier",key:"supplier",value:supplier,set:setSupplier}] as const).map(f=><select key={f.key} aria-label={f.label} className={registerControl} value={f.value} onChange={e=>{f.set(e.target.value);setPage(1);}}><option value="all">All {f.label.toLowerCase()}s</option>{options(f.key).map(v=><option key={v} value={v}>{v}</option>)}</select>)}
   </div>
   {loading?<p className="p-12 text-center text-[var(--text-secondary)]" role="status">Loading inventory…</p>:!current.rows.length?<p className="p-12 text-center text-[var(--text-secondary)]">{error?"Inventory not available.":"No matching items."}</p>:<>
    <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,.9fr)_minmax(0,.8fr)_24px] gap-3 bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] xl:grid"><span>Part / description</span><span>Manufacturer / supplier</span><span>On hand / reserved</span><span>Available / minimum</span><span>Cost / sell</span><span/></div>
    <ul className="divide-y divide-[var(--border)]">
     {current.rows.map(row=>{const b=row.balance;const unavailable=b.status==="unknown"||b.status==="not_stocked";return <li key={row.id}>
      <Link href={`/stock/${row.id}`} prefetch={false} className="grid gap-2 px-4 py-3.5 text-sm hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-600 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,.9fr)_minmax(0,.8fr)_24px] xl:items-center xl:gap-3">
       <div className="min-w-0"><p className="font-bold break-words">{row.part_number||"No part number"}</p><p className="mt-1 break-words">{row.description}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{[row.category,row.location].filter(Boolean).join(" · ")}</p></div>
       <div className="min-w-0"><p className="break-words">{row.manufacturer||"—"}</p><p className="mt-1 break-words text-[var(--text-secondary)]">{row.supplier||"No supplier"}</p></div>
       <div><p className="font-semibold tabular-nums">{unavailable?"—":quantity(b.onHand)} <span className="font-normal text-xs text-[var(--text-muted)]">on hand</span></p><p className="mt-1 text-xs text-[var(--text-secondary)]">{unavailable?"—":quantity(b.reserved)} reserved</p></div>
       <div><p className="font-bold tabular-nums">{unavailable?"—":quantity(b.available)} <span className="text-xs font-normal text-[var(--text-muted)]">available</span></p><p className="mt-1 text-xs text-[var(--text-secondary)]">Minimum {unavailable?"—":quantity(b.minimum)}{b.gap>0?` · Gap ${quantity(b.gap)}`:""}</p><span className={`mt-1 inline-flex rounded-md px-2 py-1 text-xs font-semibold ${statusStyle[b.status]}`}>{stockViews.find(v=>v.value===b.status)?.label}</span></div>
       <div><p className="tabular-nums">{money(row.unit_cost)} <span className="text-xs text-[var(--text-muted)]">cost</span></p><p className="mt-1 font-semibold tabular-nums">{money(row.unit_price)} <span className="text-xs font-normal text-[var(--text-muted)]">sell</span></p></div><ArrowRight className="hidden text-[var(--text-muted)] xl:block" size={17}/>
      </Link>
      {canManage&&branchId&&<div className="px-4 pb-3"><Link className="text-xs font-semibold text-[var(--brand)] hover:underline" href={`/stock/purchase-orders/new?stockItemId=${encodeURIComponent(row.id)}`}>Prepare purchase order</Link></div>}
     </li>})}
    </ul>
    <RegisterPager page={current.currentPage} pages={current.pages} first={current.first} last={current.last} count={filtered.length} size={size} onPage={setPage} onSize={n=>{setSize(n);setPage(1);}}/>
   </>}
  </section>
 </main>;
}

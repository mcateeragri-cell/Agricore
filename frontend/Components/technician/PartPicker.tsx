"use client";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { validPartQuantity } from "@/lib/technician-workday";
export type StockChoice={id:string;partNumber:string;description:string;quantityInStock:number;location:string;barcode:string};
type Props={ initial:StockChoice[]; edit?:{description:string;quantity:number}; busy:boolean; blocked?:boolean; error?:string; onSearch:(query:string)=>Promise<StockChoice[]>; onSave:(choice:StockChoice|null,quantity:number)=>Promise<boolean>; onClose:()=>void };
export default function PartPicker({initial,edit,busy,blocked=false,error:saveError,onSearch,onSave,onClose}:Props){
  const [query,setQuery]=useState("");const [results,setResults]=useState(initial);
  const [selection,setSelection]=useState<StockChoice|null>(null);
  const [quantity,setQuantity]=useState(String(edit?.quantity??1));
  const [searching,setSearching]=useState(false);const [error,setError]=useState("");
  const seq=useRef(0);const current=useRef(true);
  useEffect(()=>{current.current=true;return()=>{current.current=false;seq.current++;};},[]);
  async function search(){
    const id=++seq.current;setSearching(true);setError("");setSelection(null);setResults([]);
    try{const rows=await onSearch(query.trim());if(current.current&&id===seq.current)setResults(rows);}
    catch(e){if(current.current&&id===seq.current)setError(e instanceof Error?e.message:"Unable to search stock.");}
    finally{if(current.current&&id===seq.current)setSearching(false);}
  }
  const valid=validPartQuantity(quantity,edit?undefined:selection?.quantityInStock)&&(Boolean(edit)||Boolean(selection));
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={edit?"Edit part quantity":"Add a stock part"}>
    <section className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-white text-slate-900 shadow-xl dark:bg-slate-900 dark:text-slate-100 sm:max-w-lg sm:rounded-2xl">
      <header className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-700"><h2 className="text-lg font-bold">{edit?"Edit part quantity":"Add part from stock"}</h2><button aria-label="Close part picker" disabled={busy} onClick={onClose} className="rounded-lg p-3 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={20}/></button></header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {edit?<p className="font-semibold">{edit.description}</p>:<>
          <form onSubmit={e=>{e.preventDefault();void search();}} className="flex gap-2"><label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 px-3 dark:border-slate-700"><Search size={16}/><input aria-label="Search stock" placeholder="Part no., description, barcode" value={query} onChange={e=>{seq.current++;setSearching(false);setQuery(e.target.value);setSelection(null);setResults([]);}} className="min-h-12 w-full min-w-0 bg-transparent text-base outline-none" /></label><button type="submit" disabled={busy||searching} className="rounded-xl bg-emerald-700 px-4 font-semibold text-white disabled:opacity-50">{searching?"Searching…":"Search"}</button></form>
          <p className="text-xs text-slate-500 dark:text-slate-400">Stock quantities are from the existing company stock register. Search to find additional items.</p>
          {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="space-y-2">{results.length===0&&!searching?<p className="p-4 text-center text-sm text-slate-500">No stock items in this result.</p>:results.map(item=><button key={item.id} type="button" aria-pressed={selection?.id===item.id} disabled={busy||item.quantityInStock<=0} onClick={()=>{setSelection(item);setQuantity("1");}} className={`block w-full rounded-xl border p-3 text-left disabled:opacity-45 ${selection?.id===item.id?"border-emerald-600 bg-emerald-50 dark:bg-emerald-950":"border-slate-200 dark:border-slate-700"}`}><span className="block font-semibold">{item.description}</span><span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{item.partNumber||"No part number"} · {item.quantityInStock} in stock{item.location?` · ${item.location}`:""}</span></button>)}</div>
        </>}
      </div>
      <footer className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-700">
        {selection&&<p className="text-sm font-semibold">{selection.description}</p>}
        <label className="flex items-center gap-3"><span className="text-sm font-semibold">Quantity</span><input type="number" inputMode="decimal" min="0" step="any" max={edit?undefined:selection?.quantityInStock} value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={busy} className="min-h-12 w-32 rounded-xl border border-slate-300 bg-transparent px-3 text-base dark:border-slate-700"/></label>
        <button disabled={!valid||busy||blocked||searching} onClick={async()=>{if(await onSave(selection,Number(quantity)))onClose();}} className="min-h-12 w-full rounded-xl bg-emerald-700 px-4 font-semibold text-white disabled:opacity-40">{busy?"Saving…":edit?"Save quantity":"Add part to job"}</button>
        {saveError&&<p role="alert" className="text-sm font-semibold text-red-600">{saveError}</p>}
        <p className="text-xs text-slate-500">Needs a live connection. This updates stock and the job record.</p>
      </footer>
    </section>
  </div>;
}

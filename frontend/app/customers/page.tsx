"use client";
import Link from "next/link";
import {useDirectoryView} from "@/Components/records/use-directory-view";
import { useRouter } from "next/navigation";
import {useDeferredValue,useMemo,useState,useRef,type FormEvent} from "react";
import {ChevronRight,Mail,Phone,Plus,RefreshCw,MapPin} from "lucide-react";
import { supabase } from "@/lib/supabase";
import Button from "@/Components/ui/Button";
import Card from "@/Components/ui/Card";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
import {isFieldRole,type UserNavigationState} from "@/Components/navigation/navigation-types";
import {selectedBranches,workspaceKey,loadBoundedRecords,missingCustomer,customerName,searchRecords,type Scope} from "@/lib/customer-machine-workspace";
import {DirectoryList,MetricFilter,SearchBox,recordControl} from "@/Components/records/RecordDirectory";
import {useScopedDirectory} from "@/Components/records/use-scoped-directory";
type Customer={id:string;name:string;businessName:string;customerType:string;phone:string;email:string;address:string;postcode:string};
const emptyForm={name:"",businessName:"",customerType:"Farm",phone:"",email:"",address:"",postcode:"",vatNumber:"",notes:""};
async function loadCustomers(companyId:string,scope:Scope){
 const {rows,total}=await loadBoundedRecords((start,end,first)=>{
   let q=supabase.from("customers").select("id,contact_name,business_name,customer_type,phone,email,address,postcode",first?{count:"exact"}:{}).eq("company_id",companyId);
   if(scope)q=q.in("branch_id",scope);
   return q.order("business_name",{ascending:true}).order("id",{ascending:true}).range(start,end);
 });
 return {total,rows:rows.map(c=>({id:String(c.id),name:c.contact_name??"",businessName:c.business_name??"",customerType:c.customer_type??"Unspecified",phone:c.phone??"",email:c.email??"",address:c.address??"",postcode:c.postcode??""})) as Customer[]};
}
export default function CustomersPage(){
 const {userState,loading}=useNavigationUser();return <CustomerDirectory key={workspaceKey(userState)} user={userState} contextLoading={loading}/>;
}
function CustomerDirectory({user,contextLoading}:{user:UserNavigationState;contextLoading:boolean}){
 const router=useRouter(),companyId=user.activeCompany?.id??"",branchId=user.activeBranchId;
 const scope=useMemo(()=>selectedBranches(branchId,user.branchAccess,"operations"),[branchId,user.branchAccess]);
 const directory=useScopedDirectory(workspaceKey(user),companyId,scope,contextLoading,loadCustomers);
 const customers=directory.rows;
 const canCreate=!contextLoading&&user.permissions.includes("customers.edit")&&!isFieldRole(user.role)&&user.role!=="read_only"&&!!branchId&&!!scope?.includes(branchId);
 const [search,setSearch]=useDirectoryView(workspaceKey(user)+":customers:search","");const [filter,setFilter]=useDirectoryView<"all"|"incomplete"|"contactable">(workspaceKey(user)+":customers:filter","all");const [type,setType]=useDirectoryView(workspaceKey(user)+":customers:type","all");const [sort,setSort]=useDirectoryView(workspaceKey(user)+":customers:sort","name");const [page,setPage]=useDirectoryView(workspaceKey(user)+":customers:page",1);const [size,setSize]=useDirectoryView(workspaceKey(user)+":customers:size",25);
 const [showForm,setShowForm]=useState(false);const [form,setForm]=useState(emptyForm);const [isSaving,setIsSaving]=useState(false);const [formError,setFormError]=useState("");const [saveUncertain,setSaveUncertain]=useState(false);const lock=useRef(false);
 const types=[...new Set(customers.map(c=>c.customerType))].sort();
 const incomplete=customers.filter(c=>missingCustomer(c).length>0).length;
 const contactable=customers.filter(c=>c.phone.trim()||c.email.trim()).length;
 const deferredSearch=useDeferredValue(search);
 const filtered=useMemo(()=>customers.filter(c=>(filter==="all"||(filter==="incomplete"?missingCustomer(c).length>0:!!(c.phone.trim()||c.email.trim())))&&(type==="all"||c.customerType===type)&&searchRecords(deferredSearch,[c.name,c.businessName,c.customerType,c.phone,c.email,c.address,c.postcode])).sort((a,b)=>sort==="postcode"?a.postcode.localeCompare(b.postcode)||customerName(a.businessName,a.name).localeCompare(customerName(b.businessName,b.name)):customerName(a.businessName,a.name).localeCompare(customerName(b.businessName,b.name))),[customers,deferredSearch,filter,type,sort]);
 function updateForm(field:keyof typeof emptyForm,value:string){setForm(f=>({...f,[field]:value}));}
 function closeForm(){if(isSaving)return;if(JSON.stringify(form)!==JSON.stringify(emptyForm)&&!window.confirm("Close and discard unsaved customer details?"))return;setShowForm(false);setForm(emptyForm);setFormError("");setSaveUncertain(false);}
 async function handleSubmit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current||saveUncertain)return;
  if(!canCreate||!branchId||!companyId){setFormError("Select an authorised depot with customer edit permission.");return;}
  if(!form.name.trim()&&!form.businessName.trim()){setFormError("Enter a contact name or business name.");return;}
  const name=customerName(form.businessName,form.name).toLowerCase();if(customers.some(c=>customerName(c.businessName,c.name).toLowerCase()===name)&&!window.confirm("A loaded customer has this name. Create a separate record?"))return;
  lock.current=true;setIsSaving(true);setFormError("");
  try{
   const response=await fetch("/api/auth/company-context",{cache:"no-store",credentials:"same-origin"});const context=await response.json();
   if(!response.ok||context.activeCompany?.id!==companyId||context.activeBranchId!==branchId||!context.user?.permissions?.includes("customers.edit"))throw new Error("Workspace or permissions changed. Refresh before saving.");
   const {data,error}=await supabase.from("customers").insert({company_id:companyId,branch_id:branchId,contact_name:form.name.trim(),business_name:form.businessName.trim(),customer_type:form.customerType,phone:form.phone.trim(),email:form.email.trim(),address:form.address.trim(),postcode:form.postcode.trim().toUpperCase(),vat_number:form.vatNumber.trim(),notes:form.notes.trim()}).select("id").single();
   if(error||!data?.id)throw new Error(error?.message??"No saved customer returned.");
   setForm(emptyForm);setShowForm(false);router.push("/customers/"+encodeURIComponent(data.id));
  }catch(e){setSaveUncertain(true);setFormError((e instanceof Error?e.message:"Unable to save customer")+". Check the directory before creating another record.");}
  finally{lock.current=false;setIsSaving(false);}
 }
 const display=(n:number)=>directory.loading||directory.error?"—":n;
 return (<main className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8">
 <WorkspaceHeader title="Customers" meta={<p className="text-sm text-[var(--text-secondary)]">{user.activeCompany?.name??"Customer directory"} · {user.branches.find(b=>b.id===branchId)?.name??"Authorised depots"}</p>} actions={<><button className={recordControl+" inline-flex items-center gap-2"} disabled={directory.loading} onClick={()=>void directory.refresh()}><RefreshCw size={16}/> Refresh</button>{canCreate&&<Button onClick={()=>{setForm(emptyForm);setFormError("");setSaveUncertain(false);setShowForm(true);}}><Plus size={16} className="mr-1 inline"/> Add customer</Button>}</>}/>
 {!canCreate&&user.permissions.includes("customers.edit")&&!branchId&&!contextLoading&&<p className="text-sm text-[var(--text-secondary)]">Select a specific depot to add a customer.</p>}
 <div className="grid grid-cols-3 gap-2 sm:gap-3">{([{id:"all",label:"Loaded customers",n:customers.length},{id:"incomplete",label:"Incomplete profiles",n:incomplete},{id:"contactable",label:"Phone or email",n:contactable}] as const).map(m=><MetricFilter key={m.id} label={m.label} value={display(m.n)} active={filter===m.id} onClick={()=>{setFilter(m.id);setPage(1);}}/>)}</div>
 <div className="flex flex-wrap items-center gap-2"><SearchBox value={search} onChange={v=>{setSearch(v);setPage(1);}} placeholder="Search name, contact, postcode…"/><select aria-label="Customer type" className={recordControl} value={type} onChange={e=>{setType(e.target.value);setPage(1);}}><option value="all">All types</option>{types.map(t=><option key={t}>{t}</option>)}</select><select aria-label="Sort by" className={recordControl} value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="name">Name A–Z</option><option value="postcode">Postcode</option></select><button className={recordControl} onClick={()=>{setSearch("");setFilter("all");setType("all");setSort("name");setPage(1);}}>Clear</button></div>
 <DirectoryList records={filtered} page={page} size={size} setPage={setPage} setSize={setSize} loading={directory.loading} error={directory.error} empty={customers.length?"No customers match your filters.":"No customers recorded in this workspace."} refresh={()=>void directory.refresh()} total={directory.total} loaded={customers.length} render={c=><article key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-[var(--surface-muted)]">
   <Link prefetch={false} href={`/customers/${encodeURIComponent(c.id)}`} className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold text-[var(--text-primary)]">{customerName(c.businessName,c.name)}</p><div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">{c.businessName&&c.name&&<span>{c.name}</span>}<span>{c.customerType}</span>{c.postcode&&<span className="inline-flex items-center gap-1"><MapPin size={13}/>{c.postcode}</span>}{missingCustomer(c).length>0&&<span className="rounded-md bg-amber-100 px-2 py-1 text-amber-900">Missing {missingCustomer(c).join(", ")}</span>}</div></Link>
   <div className="flex min-w-0 flex-1 basis-44 flex-wrap items-center gap-x-3 gap-y-1 text-sm">{c.phone&&<a href={`tel:${c.phone}`} className="inline-flex min-h-9 items-center gap-1 text-emerald-700 dark:text-emerald-300"><Phone size={14}/>{c.phone}</a>}{c.email&&<a href={`mailto:${c.email}`} className="inline-flex min-w-0 items-center gap-1 break-all text-emerald-700 dark:text-emerald-300"><Mail size={14} className="shrink-0"/>{c.email}</a>}{!c.phone&&!c.email&&<span className="text-[var(--text-muted)]">No contact details</span>}</div>
   <Link prefetch={false} aria-label={`Open ${customerName(c.businessName,c.name)}`} href={`/customers/${encodeURIComponent(c.id)}`} className={recordControl+" inline-flex shrink-0 items-center gap-1"}>Open<ChevronRight size={16}/></Link>
 </article>}/>
       {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 md:items-center"
          role="dialog" aria-modal="true" aria-label="Add customer"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeForm();
            }
          }}
        >
          <Card className="my-4 w-full max-w-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <h2 className="text-xl font-bold">
                  Add new customer
                </h2>

                <p className="text-sm text-slate-500">
                  Enter a contact or business name. Other details can be completed later.
                </p>
              </div>

              <button
                type="button"
                onClick={closeForm}
                disabled={isSaving}
                className="rounded-lg px-3 py-2 text-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Close customer form"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6">
              {formError && (
                <div className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <fieldset disabled={isSaving} className="grid gap-4 md:grid-cols-2">
                <label className="text-sm font-semibold">
                  Contact name
                  <input
                    value={form.name}
                    onChange={(event) =>
                      updateForm(
                        "name",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. Robert Davidson"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Farm or business name
                  <input
                    value={form.businessName}
                    onChange={(event) =>
                      updateForm(
                        "businessName",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. R. Davidson & Sons"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Customer type
                  <select
                    value={form.customerType}
                    onChange={(event) =>
                      updateForm(
                        "customerType",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  >
                    <option>Farm</option>
                    <option>Contractor</option>
                    <option>Commercial</option>
                    <option>Dealership</option>
                    <option>Private customer</option>
                  </select>
                </label>

                <label className="text-sm font-semibold">
                  Phone number
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(event) =>
                      updateForm(
                        "phone",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. 07700 900123"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Email address
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) =>
                      updateForm(
                        "email",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="customer@example.com"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Postcode
                  <input
                    value={form.postcode}
                    onChange={(event) =>
                      updateForm(
                        "postcode",
                        event.target.value.toUpperCase(),
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal uppercase outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="BT32 4AA"
                  />
                </label>

                <label className="text-sm font-semibold md:col-span-2">
                  Address
                  <input
                    value={form.address}
                    onChange={(event) =>
                      updateForm(
                        "address",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="Farm or business address"
                  />
                </label>

                <label className="text-sm font-semibold">
                  VAT number
                  <input
                    value={form.vatNumber}
                    onChange={(event) =>
                      updateForm(
                        "vatNumber",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="GB 123 4567 89"
                  />
                </label>

                <label className="text-sm font-semibold md:col-span-2">
                  Customer notes
                  <textarea
                    value={form.notes}
                    onChange={(event) =>
                      updateForm(
                        "notes",
                        event.target.value,
                      )
                    }
                    rows={4}
                    className="mt-2 w-full resize-none rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="Machine details, payment terms, site instructions or other notes..."
                  />
                </label>
              </fieldset>

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  onClick={closeForm}
                  disabled={isSaving}
                >
                  Cancel
                </Button>

                <Button
                  type="submit"
                  disabled={isSaving || saveUncertain}
                >
                  {isSaving
                    ? "Saving customer..."
                    : "Save & open customer"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </main>);
}

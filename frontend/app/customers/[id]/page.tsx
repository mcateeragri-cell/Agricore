"use client";

import Link from "next/link";
import {
  FormEvent,
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Button from "../../../Components/ui/Button";
import Card from "../../../Components/ui/Card";
import { useNavigationUser } from "../../../Components/navigation/use-navigation-user";
import { isFieldRole } from "../../../Components/navigation/navigation-types";
import PortalAccess from "@/Components/customer-portal/PortalAccess";
import { type UserNavigationState } from "@/Components/navigation/navigation-types";
import { selectedBranches, hasScope, inScope, workspaceKey, customerName, validMachineFields, hourLabel, searchRecords, loadBoundedRecords } from "@/lib/customer-machine-workspace";
import { DirectoryList, SearchBox, recordControl, recordPanel } from "@/Components/records/RecordDirectory";
import RecordHistory, { canHistory } from "@/Components/records/RecordHistory";

type Customer = {
  id: string;
  branchId: string | null;
  name: string;
  businessName: string;
  customerType: string;
  phone: string;
  email: string;
  address: string;
  postcode: string;
  vatNumber: string;
  notes: string;
};

type Machine = {
  id: string;
  customerId: string;
  make: string;
  model: string;
  machineType: string;
  year: string;
  registration: string;
  serialNumber: string;
  hours: string;
  usageProfile: "light" | "medium" | "heavy";
  estimatedHoursPerWeek: string;
  notes: string;
};

const emptyCustomerForm = {
  contactName: "",
  businessName: "",
  customerType: "Farm",
  phone: "",
  email: "",
  address: "",
  postcode: "",
  vatNumber: "",
  notes: "",
};

const emptyMachineForm = {
  make: "",
  model: "",
  machineType: "Tractor",
  year: "",
  registration: "",
  serialNumber: "",
  hours: "",
  usageProfile: "medium" as "light" | "medium" | "heavy",
  estimatedHoursPerWeek: "25",
  notes: "",
};

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const customerId = params.id;

  const { userState, loading } = useNavigationUser();
  if (loading) return <main className="p-6" role="status">Loading workspace…</main>;
  return <CustomerWorkspace key={workspaceKey(userState)+customerId} userState={userState} customerId={customerId}/>;
}
function CustomerWorkspace({userState,customerId}:{userState:UserNavigationState;customerId:string}) {
  const companyId=userState.activeCompany?.id??"";
  const router=useRouter();
  const scope=useMemo(()=>selectedBranches(userState.activeBranchId,userState.branchAccess,"operations"),[userState.activeBranchId,userState.branchAccess]);
  const office=!isFieldRole(userState.role)&&userState.role!=="read_only";
  const canEditCustomer=office&&userState.permissions.includes("customers.edit");
  const [tab,setTab]=useState("overview"),[search,setSearch]=useState(""),[page,setPage]=useState(1),[size,setSize]=useState(25);
  const [machineTotal,setMachineTotal]=useState<number|null>(null),[listError,setListError]=useState(""),[loadingMachines,setLoadingMachines]=useState(false);
  const lock=useRef(false);
  const [uncertain,setUncertain]=useState(false);
  const [customer, setCustomer] =
    useState<Customer | null>(null);

  const [machines, setMachines] = useState<Machine[]>([]);

  const [showCustomerForm, setShowCustomerForm] =
    useState(false);
  const [customerForm, setCustomerForm] =
    useState(emptyCustomerForm);
  const [isSavingCustomer, setIsSavingCustomer] =
    useState(false);
  const [customerError, setCustomerError] = useState("");

  const [showMachineForm, setShowMachineForm] =
    useState(false);

  const [machineForm, setMachineForm] =
    useState(emptyMachineForm);

  const [isLoading, setIsLoading] = useState(true);
  const [isSavingMachine, setIsSavingMachine] =
    useState(false);

  const [pageError, setPageError] = useState("");
  const [machineError, setMachineError] = useState("");

  const canAddMachine=office&&userState.enabledFeatures.includes("machines")&&userState.permissions.includes("machines.edit")&&!!customer?.branchId&&customer.branchId===userState.activeBranchId&&inScope(customer.branchId,scope);
  const loadCustomer = useCallback(async () => {
    if(!companyId||!hasScope(scope)){setCustomer(null);setPageError("Select an authorised company and depot.");return null;}
    let query=supabase.from("customers").select("*").eq("id",customerId).eq("company_id",companyId);
    if(scope!==null)query=query.in("branch_id",scope);
    const {data,error}=await query.maybeSingle();
    if (error) {
      console.error("Error loading customer:", error);
      setPageError(
        `Unable to load customer: ${error.message}`,
      );
      return null;
    }

    if (!data) {
      setCustomer(null);
      return null;
    }

    const loadedCustomer: Customer = {
      id: data.id,
      branchId: data.branch_id??null,
      name: data.contact_name ?? "",
      businessName: data.business_name ?? "",
      customerType: data.customer_type ?? "Farm",
      phone: data.phone ?? "",
      email: data.email ?? "",
      address: data.address ?? "",
      postcode: data.postcode ?? "",
      vatNumber: data.vat_number ?? "",
      notes: data.notes ?? "",
    };

    setCustomer(loadedCustomer);
    return loadedCustomer;
  }, [companyId, customerId, scope]);

  const loadMachines = useCallback(async()=>{
    if(!companyId||!hasScope(scope))return;
    setLoadingMachines(true);setListError("");
    try {
      const result=await loadBoundedRecords(async(start,end,first)=>{
        let query=supabase.from("machines").select("*",first?{count:"exact"}:{}).eq("customer_id",customerId).eq("company_id",companyId);
        if(scope!==null)query=query.in("branch_id",scope);
        return await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(start,end);
      });
      const loadedMachines:Machine[]=result.rows.map(machine=>({
        id: machine.id,
        customerId: machine.customer_id,
        make: machine.make ?? "",
        model: machine.model ?? "",
        machineType: machine.machine_type ?? "Other",
        year:
          machine.year === null ||
          machine.year === undefined
            ? ""
            : String(machine.year),
        registration: machine.registration ?? "",
        serialNumber: machine.serial_number ?? "",
        hours:
          machine.hours === null ||
          machine.hours === undefined
            ? ""
            : String(machine.hours),
        usageProfile: machine.usage_profile ?? "medium",
        estimatedHoursPerWeek: String(
          machine.estimated_hours_per_week ?? 25,
        ),
        notes: machine.notes ?? "",
      }));
      setMachines(loadedMachines);setMachineTotal(result.total);
    }catch(error){setMachines([]);setMachineTotal(null);setListError(error instanceof Error?error.message:"Unable to load machines.");}
    finally{setLoadingMachines(false);}
  },[companyId,customerId,scope]);
  const loadPageData=useCallback(async()=>{
    setIsLoading(true);setPageError("");
    try{const loaded=await loadCustomer();if(loaded&&userState.enabledFeatures.includes("machines"))await loadMachines();}
    catch(e){setPageError(e instanceof Error?e.message:"Unable to load customer.");setCustomer(null);}
    finally{setIsLoading(false);}
  },[loadCustomer,loadMachines,userState.enabledFeatures]);
  useEffect(()=>{void loadPageData();},[loadPageData]);

  function openCustomerForm() {
    if (!customer || !canEditCustomer) {
      return;
    }

    setCustomerError("");
    setCustomerForm({
      contactName: customer.name,
      businessName: customer.businessName,
      customerType: customer.customerType,
      phone: customer.phone,
      email: customer.email,
      address: customer.address,
      postcode: customer.postcode,
      vatNumber: customer.vatNumber,
      notes: customer.notes,
    });
    setShowCustomerForm(true);
  }

  function closeCustomerForm() {
    if (isSavingCustomer) {
      return;
    }

    setShowCustomerForm(false);
    setCustomerError("");
  }

  function updateCustomerForm(
    field: keyof typeof emptyCustomerForm,
    value: string,
  ) {
    setCustomerForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleCustomerSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!canEditCustomer || isSavingCustomer) {
      setCustomerError(
        "Your account is not authorised to edit this customer.",
      );
      return;
    }

    if (
      !customerForm.contactName.trim() &&
      !customerForm.businessName.trim()
    ) {
      setCustomerError(
        "Enter either a contact name or a business name.",
      );
      return;
    }

    setIsSavingCustomer(true);
    setCustomerError("");

    try {
      const response = await fetch(
        `/api/customers/${customerId}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(customerForm),
        },
      );

      const result = (await response.json()) as {
        customer?: Customer;
        error?: string;
      };

      if (!response.ok || !result.customer) {
        throw new Error(
          result.error || "Unable to update customer.",
        );
      }

      setCustomer(result.customer);
      setShowCustomerForm(false);
    } catch (error) {
      console.error("Unable to update customer:", error);
      setCustomerError(
        error instanceof Error
          ? error.message
          : "Unable to update customer.",
      );
    } finally {
      setIsSavingCustomer(false);
    }
  }

  function updateMachineForm(
    field: keyof typeof emptyMachineForm,
    value: string,
  ) {
    setMachineForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function openMachineForm() {
    if(!canAddMachine||uncertain)return;
    setMachineError("");
    setShowMachineForm(true);
  }

  function closeMachineForm() {
    if (isSavingMachine) {
      return;
    }

    setShowMachineForm(false);
    setMachineForm(emptyMachineForm);
    setMachineError("");
  }

  async function handleMachineSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if(lock.current||uncertain||!canAddMachine||!customer?.branchId)return;
    if(!machineForm.make.trim()||!machineForm.model.trim()){setMachineError("Machine make and model are required.");return;}
    const validation=validMachineFields(machineForm.year,machineForm.hours,machineForm.estimatedHoursPerWeek);
    if(validation){setMachineError(validation);return;}
    if(machineForm.serialNumber.trim()&&machines.some(m=>m.serialNumber.trim().toLowerCase()===machineForm.serialNumber.trim().toLowerCase())){setMachineError("A loaded machine already has this serial number. Review its record first.");return;}
    setIsSavingMachine(true);setMachineError("");lock.current=true;
    let attempted=false;
    try{
      const response=await fetch("/api/auth/company-context",{cache:"no-store"});
      const ctx=await response.json();
      if(!response.ok||ctx.activeCompany?.id!==companyId||ctx.activeBranchId!==customer.branchId||!ctx.user?.permissions?.includes("machines.edit")||!ctx.branchAccess?.accessibleOperationalBranchIds?.includes(customer.branchId))throw new Error("Workspace permissions or depot changed. Refresh before saving.");
      const existing=await supabase.from("customers").select("id").eq("id",customerId).eq("company_id",companyId).eq("branch_id",customer.branchId).maybeSingle();
      if(existing.error||!existing.data)throw new Error("Customer is no longer available in this depot.");
      attempted=true;
      const {data,error}=await supabase.from("machines").insert({company_id:companyId,branch_id:customer.branchId,customer_id:customerId,make:machineForm.make.trim(),model:machineForm.model.trim(),machine_type:machineForm.machineType,year:machineForm.year.trim()?Number(machineForm.year):null,registration:machineForm.registration.trim().toUpperCase(),serial_number:machineForm.serialNumber.trim(),hours:machineForm.hours.trim()?Number(machineForm.hours):null,usage_profile:machineForm.usageProfile,estimated_hours_per_week:Number(machineForm.estimatedHoursPerWeek),notes:machineForm.notes.trim()}).select("id").single();
      if(error||!data)throw new Error(error?.message||"No machine ID returned.");
      setShowMachineForm(false);router.push(`/customers/${customerId}/machines/${data.id}`);
    }catch(e){setUncertain(attempted);setMachineError((e instanceof Error?e.message:"Unable to save machine.")+(attempted?" Review the machine list and refresh before retrying to avoid a duplicate.":""));}
    finally{lock.current=false;setIsSavingMachine(false);}
  }

  if (isLoading) {
    return (
      <main className="p-6 lg:p-8">
        <Card className="p-10 text-center">
          <p className="font-semibold text-slate-700">
            Loading customer...
          </p>
        </Card>
      </main>
    );
  }

  if (!customer) {
    return (
      <main className="p-6 lg:p-8">
        <Card className="p-8 text-center">
          <h1 className="text-2xl font-bold">
            Customer not found
          </h1>

          <p className="mt-2 text-slate-500">
            This customer record could not be found.
          </p>

          {pageError && (
            <p className="mt-3 text-sm text-red-700">
              {pageError}
            </p>
          )}

          <Link
            href="/customers"
            className="mt-5 inline-block font-semibold text-[#176b4d] hover:underline"
          >
            ← Back to customers
          </Link>
        </Card>
      </main>
    );
  }

  const tabs=[{id:"overview",label:"Overview"},...(userState.enabledFeatures.includes("machines")?[{id:"machines",label:"Machines"}]:[]),...(canHistory(userState,"jobs")?[{id:"jobs",label:"Jobs"}]:[]),...(canHistory(userState,"quotes")||canHistory(userState,"invoices")?[{id:"finance",label:"Quotes & invoices"}]:[]),...(canEditCustomer?[{id:"portal",label:"Portal access"}]:[])];
  const filtered=machines.filter(m=>searchRecords(search,[m.make,m.model,m.registration,m.serialNumber,m.machineType,m.year]));
  return (
    <main className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8">
      <Link href="/customers" className="text-sm font-semibold hover:underline">← Customers</Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><div className="text-sm text-[var(--text-secondary)]">{customer.customerType}</div><h1 className="text-3xl font-bold">{customerName(customer.businessName,customer.name)}</h1>{customer.businessName&&customer.name&&<p className="text-[var(--text-secondary)]">{customer.name}</p>}<div className="mt-3 flex flex-wrap gap-2">{customer.phone&&<a className={recordControl+" inline-flex items-center"} href={`tel:${customer.phone}`}>Call {customer.phone}</a>}{customer.email&&<a className={recordControl+" inline-flex items-center"} href={`mailto:${customer.email}`}>Email</a>}</div></div>
        <div className="flex flex-wrap gap-2">{office&&userState.enabledFeatures.includes("jobs")&&userState.permissions.includes("jobs.edit")&&<Link className="inline-flex min-h-11 items-center rounded-xl bg-[#103d2e] px-4 font-semibold text-white" href={`/jobs/new?customerId=${customerId}`}>+ New job</Link>}{office&&userState.enabledFeatures.includes("quotes")&&userState.permissions.includes("quotes.manage")&&<Link href={`/quotes/new?scope=service&customerId=${customerId}`} className={recordControl+" inline-flex items-center"}>+ New quote</Link>}{canAddMachine&&<Button onClick={openMachineForm} disabled={uncertain}>+ Add machine</Button>}{canEditCustomer&&<Button variant="secondary" onClick={openCustomerForm}>Edit customer</Button>}</div>
      </header>
      {pageError&&<p role="alert" className="text-red-700 dark:text-red-300">{pageError}</p>}
      <nav aria-label="Customer workspace" className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">{tabs.map(t=><button type="button" key={t.id} aria-pressed={tab===t.id} onClick={()=>setTab(t.id)} className={recordControl+(tab===t.id?" border-emerald-600 font-bold ring-1 ring-emerald-600":"")}>{t.label}{t.id==="machines"&&!listError&&!loadingMachines&&machineTotal!==null?` · ${machineTotal}`:""}</button>)}</nav>
      {tab==="overview"&&<div className="grid gap-4 lg:grid-cols-2"><section className={recordPanel+" p-5"}><h2 className="font-bold text-lg">Contact details</h2><dl className="mt-4 grid gap-4 sm:grid-cols-2">{[["Contact",customer.name],["Phone",customer.phone],["Email",customer.email],["VAT number",customer.vatNumber],["Address",customer.address],["Postcode",customer.postcode]].map(([name,value])=><div key={name}><dt className="text-sm text-[var(--text-secondary)]">{name}</dt><dd className="break-words font-medium">{value||"Not provided"}</dd></div>)}</dl></section><section className={recordPanel+" p-5"}><h2 className="font-bold text-lg">Customer notes</h2><p className="mt-3 whitespace-pre-wrap text-sm">{customer.notes||"No notes recorded."}</p></section>{userState.enabledFeatures.includes("machines")&&<button onClick={()=>setTab("machines")} className={recordPanel+" p-5 text-left hover:bg-[var(--surface-muted)]"}><p className="font-bold">Machines →</p><p className="mt-1 text-sm text-[var(--text-secondary)]">{listError?"Register unavailable":loadingMachines?"Loading…":machineTotal!==null?`${machineTotal} visible machines`:`${machines.length} loaded machines`}</p></button>}{canHistory(userState,"jobs")&&<button onClick={()=>setTab("jobs")} className={recordPanel+" p-5 text-left hover:bg-[var(--surface-muted)]"}><p className="font-bold">Service history →</p><p className="mt-1 text-sm text-[var(--text-secondary)]">Review open and completed jobs</p></button>}</div>}
      {tab==="machines"&&<><SearchBox value={search} onChange={v=>{setSearch(v);setPage(1);}} placeholder="Search make, model, registration or serial"/>{uncertain&&<p role="alert" className="text-amber-700">Machine save outcome needs review. Refresh before adding another.</p>}<DirectoryList records={filtered} page={page} size={size} setPage={setPage} setSize={setSize} loading={loadingMachines} error={listError} empty="No matching machines in this depot." refresh={loadMachines} total={machineTotal} loaded={machines.length} render={m=><Link key={m.id} prefetch={false} href={`/customers/${customerId}/machines/${m.id}`} className="grid gap-1 p-4 hover:bg-[var(--surface-muted)] sm:grid-cols-[2fr_1fr_1fr_1fr] sm:items-center"><div><p className="font-semibold">{m.make} {m.model}</p><p className="text-sm text-[var(--text-secondary)]">{m.machineType} {m.year}</p></div><span className="text-sm">{m.registration||"No registration"}</span><span className="text-sm">{m.serialNumber||"No serial"}</span><span className="text-sm font-semibold">{hourLabel(m.hours)} →</span></Link>}/></>}
      {tab==="jobs"&&canHistory(userState,"jobs")&&<RecordHistory user={userState} customerId={customerId} kind="jobs"/>}
      {tab==="finance"&&<div className="space-y-4">{canHistory(userState,"quotes")&&<RecordHistory user={userState} customerId={customerId} kind="quotes"/>}{canHistory(userState,"invoices")&&<RecordHistory user={userState} customerId={customerId} kind="invoices"/>}</div>}
      {tab==="portal"&&canEditCustomer&&<PortalAccess key={customerId} customerId={customerId}/>}
      {showCustomerForm && customer && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 md:items-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeCustomerForm();
            }
          }}
        >
          <Card className="my-4 w-full max-w-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <h2 className="text-xl font-bold">
                  Edit customer
                </h2>

                <p className="text-sm text-slate-500">
                  Update the customer&apos;s contact and account details.
                </p>
              </div>

              <button
                type="button"
                onClick={closeCustomerForm}
                disabled={isSavingCustomer}
                className="rounded-lg px-3 py-2 text-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Close customer form"
              >
                ×
              </button>
            </div>

            <form
              onSubmit={handleCustomerSubmit}
              className="p-6"
            >
              {customerError && (
                <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {customerError}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                <label className="text-sm font-semibold">
                  Contact name
                  <input
                    value={customerForm.contactName}
                    onChange={(event) =>
                      updateCustomerForm(
                        "contactName",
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
                    value={customerForm.businessName}
                    onChange={(event) =>
                      updateCustomerForm(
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
                    value={customerForm.customerType}
                    onChange={(event) =>
                      updateCustomerForm(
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
                    value={customerForm.phone}
                    onChange={(event) =>
                      updateCustomerForm(
                        "phone",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Email address
                  <input
                    type="email"
                    value={customerForm.email}
                    onChange={(event) =>
                      updateCustomerForm(
                        "email",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Postcode
                  <input
                    value={customerForm.postcode}
                    onChange={(event) =>
                      updateCustomerForm(
                        "postcode",
                        event.target.value.toUpperCase(),
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal uppercase outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold md:col-span-2">
                  Address
                  <input
                    value={customerForm.address}
                    onChange={(event) =>
                      updateCustomerForm(
                        "address",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold">
                  VAT number
                  <input
                    value={customerForm.vatNumber}
                    onChange={(event) =>
                      updateCustomerForm(
                        "vatNumber",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal uppercase outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold md:col-span-2">
                  Customer notes
                  <textarea
                    rows={4}
                    value={customerForm.notes}
                    onChange={(event) =>
                      updateCustomerForm(
                        "notes",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full resize-none rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  onClick={closeCustomerForm}
                  disabled={isSavingCustomer}
                >
                  Cancel
                </Button>

                <Button
                  type="submit"
                  disabled={isSavingCustomer}
                >
                  {isSavingCustomer
                    ? "Saving changes..."
                    : "Save changes"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {showMachineForm && canAddMachine && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 md:items-center"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeMachineForm();
            }
          }}
        >
          <Card className="my-4 w-full max-w-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
              <div>
                <h2 className="text-xl font-bold">
                  Add machine
                </h2>

                <p className="text-sm text-slate-500">
                  Add equipment belonging to{" "}
                  {customer.businessName}.
                </p>
              </div>

              <button
                type="button"
                onClick={closeMachineForm}
                disabled={isSavingMachine}
                className="rounded-lg px-3 py-2 text-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                aria-label="Close machine form"
              >
                ×
              </button>
            </div>

            <form
              onSubmit={handleMachineSubmit}
              className="p-6"
            >
              {machineError && (
                <div className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {machineError}
                </div>
              )}

              <div className="grid gap-5 md:grid-cols-2">
                <label className="text-sm font-semibold">
                  Make *
                  <input
                    required
                    value={machineForm.make}
                    onChange={(event) =>
                      updateMachineForm(
                        "make",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. New Holland"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Model *
                  <input
                    required
                    value={machineForm.model}
                    onChange={(event) =>
                      updateMachineForm(
                        "model",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. T7.245"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Machine type
                  <select
                    value={machineForm.machineType}
                    onChange={(event) =>
                      updateMachineForm(
                        "machineType",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  >
                    <option>Tractor</option>
                    <option>Telehandler</option>
                    <option>Loader</option>
                    <option>Excavator</option>
                    <option>Combine</option>
                    <option>Forage harvester</option>
                    <option>Implement</option>
                    <option>Trailer</option>
                    <option>Dairy equipment</option>
                    <option>Other</option>
                  </select>
                </label>

                <label className="text-sm font-semibold">
                  Year
                  <input
                    type="number"
                    min="1900"
                    max="2100"
                    value={machineForm.year}
                    onChange={(event) =>
                      updateMachineForm(
                        "year",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. 2020"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Registration
                  <input
                    value={machineForm.registration}
                    onChange={(event) =>
                      updateMachineForm(
                        "registration",
                        event.target.value.toUpperCase(),
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal uppercase outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. ABZ 1234"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Serial number
                  <input
                    value={machineForm.serialNumber}
                    onChange={(event) =>
                      updateMachineForm(
                        "serialNumber",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="Machine serial or VIN"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Current hours
                  <input
                    type="number"
                    min="0"
                    value={machineForm.hours}
                    onChange={(event) =>
                      updateMachineForm(
                        "hours",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="e.g. 4385"
                  />
                </label>

                <label className="text-sm font-semibold">
                  Usage level
                  <select
                    value={machineForm.usageProfile}
                    onChange={(event) => {
                      const profile = event.target.value as
                        | "light"
                        | "medium"
                        | "heavy";
                      setMachineForm((current) => ({
                        ...current,
                        usageProfile: profile,
                        estimatedHoursPerWeek:
                          profile === "light"
                            ? "10"
                            : profile === "heavy"
                              ? "50"
                              : "25",
                      }));
                    }}
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  >
                    <option value="light">Light usage</option>
                    <option value="medium">Medium usage</option>
                    <option value="heavy">Heavy usage</option>
                  </select>
                </label>

                <label className="text-sm font-semibold">
                  Estimated hours per week
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={machineForm.estimatedHoursPerWeek}
                    onChange={(event) =>
                      updateMachineForm(
                        "estimatedHoursPerWeek",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                  />
                </label>

                <label className="text-sm font-semibold md:col-span-2">
                  Machine notes
                  <textarea
                    rows={4}
                    value={machineForm.notes}
                    onChange={(event) =>
                      updateMachineForm(
                        "notes",
                        event.target.value,
                      )
                    }
                    className="mt-2 w-full resize-none rounded-lg border border-slate-300 px-4 py-2.5 font-normal outline-none focus:border-[#176b4d] focus:ring-2 focus:ring-[#176b4d]/10"
                    placeholder="Specifications, attachments, known faults or service information..."
                  />
                </label>
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  onClick={closeMachineForm}
                  disabled={isSavingMachine}
                >
                  Cancel
                </Button>

                <Button
                  type="submit"
                  disabled={isSavingMachine || uncertain}
                >
                  {isSavingMachine
                    ? "Saving machine..."
                    : "Save machine"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </main>
  );
}
"use client";

import Link from "next/link";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
} from "react";
import { useParams } from "next/navigation";

import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { isFieldRole } from "@/Components/navigation/navigation-types";
import { supabase } from "@/lib/supabase";
import Card from "../../../../../Components/ui/Card";
import EditMachineModal from "./EditMachineModal";
import HourHistory from "./HourHistory";
import MachineDetails from "./MachineDetails";
import MachineHeader from "./MachineHeader";
import MachineQrSticker from "./MachineQrSticker";
import OperatorPinManager from "@/Components/passport/operator-pin-manager";
import OperatorReportsPanel from "@/Components/passport/operator-reports-panel";
import MachineInsightsLinks from "./MachineInsightsLinks";
import {type UserNavigationState} from "@/Components/navigation/navigation-types";
import {workspaceKey,selectedBranches,hasScope,inScope,validMachineFields,validateHourReading,hourLabel} from "@/lib/customer-machine-workspace";
import {recordControl} from "@/Components/records/RecordDirectory";
import RecordHistory,{canHistory} from "@/Components/records/RecordHistory";
import MachineNotes from "./MachineNotes";
import RecordHoursModal from "./RecordHoursModal";
import {
  emptyHourReadingForm,
  emptyMachineForm,
  getTodayDate,
  type Customer,
  type HourReading,
  type HourReadingForm,
  type Machine,
  type MachineForm,
} from "./types";
import ServiceProgrammesPanel from "./ServiceProgrammesPanel";

export default function MachineProfilePage() {
  const params = useParams<{
    id: string;
    machineId: string;
  }>();

  const customerId = params.id;
  const machineId = params.machineId;

  const {userState,loading}=useNavigationUser();
  if(loading)return <main className="p-6" role="status">Loading workspace…</main>;
  return <MachineWorkspace key={workspaceKey(userState)+customerId+machineId} userState={userState} customerId={customerId} machineId={machineId}/>;
}
function MachineWorkspace({userState,customerId,machineId}:{userState:UserNavigationState;customerId:string;machineId:string}){
  const companyLoading=false;
  const companyId=userState.activeCompany?.id??"";
  const scope=useMemo(()=>selectedBranches(userState.activeBranchId,userState.branchAccess,"operations"),[userState.activeBranchId,userState.branchAccess]);
  const [branchId,setBranchId]=useState<string|null>(null);
  const [tab,setTab]=useState("overview");
  const [hoursLoading,setHoursLoading]=useState(false),[historyError,setHistoryError]=useState(""),[historyCount,setHistoryCount]=useState<number|null>(null);
  const [hourUncertain,setHourUncertain]=useState(false);
  const lock=useRef(false);
  const office=!isFieldRole(userState.role)&&userState.role!=="read_only";
  const canEdit=office&&userState.permissions.includes("machines.edit")&&!!branchId&&inScope(branchId,scope)&&(!userState.activeBranchId||userState.activeBranchId===branchId);
  const canService=userState.enabledFeatures.includes("service_programmes")&&(userState.permissions.includes("service_programmes.manage")||userState.permissions.includes("service_programmes.view"));
  const canManageService=office&&userState.permissions.includes("service_programmes.manage")&&!!branchId&&branchId===userState.activeBranchId;
  const [customer, setCustomer] =
    useState<Customer | null>(null);

  const [machine, setMachine] =
    useState<Machine | null>(null);

  const [hourReadings, setHourReadings] =
    useState<HourReading[]>([]);

  const [isLoading, setIsLoading] =
    useState(true);

  const [errorMessage, setErrorMessage] =
    useState("");

  const [showEditForm, setShowEditForm] =
    useState(false);

  const [machineForm, setMachineForm] =
    useState<MachineForm>(
      emptyMachineForm,
    );

  const [isSaving, setIsSaving] =
    useState(false);

  const [saveError, setSaveError] =
    useState("");

  const [showHourForm, setShowHourForm] =
    useState(false);

  const [hourForm, setHourForm] =
    useState<HourReadingForm>(
      emptyHourReadingForm,
    );

  const [isSavingHours, setIsSavingHours] =
    useState(false);

  const [hourError, setHourError] =
    useState("");

  const loadMachineProfile=useCallback(async()=>{
    setIsLoading(true);setErrorMessage("");
    if(!companyId||!hasScope(scope)){setMachine(null);setCustomer(null);setErrorMessage("Select an authorised depot.");setIsLoading(false);return;}
    try{
      let mq=supabase.from("machines").select("*").eq("id",machineId).eq("customer_id",customerId).eq("company_id",companyId);
      if(scope!==null)mq=mq.in("branch_id",scope);
      const machineResult=await mq.maybeSingle();
      if(machineResult.error)throw machineResult.error;
      if(!machineResult.data){setMachine(null);setCustomer(null);return;}
      setBranchId(machineResult.data.branch_id??null);
      const customerResult=await supabase.from("customers").select("id,contact_name,business_name").eq("id",customerId).eq("company_id",companyId).maybeSingle();
      if(customerResult.error)throw customerResult.error;
      if (customerResult.data) {
        setCustomer({
          id: customerResult.data.id,
          contactName:
            customerResult.data
              .contact_name ?? "",
          businessName:
            customerResult.data
              .business_name ?? "",
        });
      } else {
        setCustomer(null);
      }

      if (machineResult.data) {
        setMachine({
          id: machineResult.data.id,
          customerId:
            machineResult.data
              .customer_id,
          make:
            machineResult.data.make ??
            "",
          model:
            machineResult.data.model ??
            "",
          machineType:
            machineResult.data
              .machine_type ??
            "Other",
          year:
            machineResult.data.year ===
              null ||
            machineResult.data.year ===
              undefined
              ? ""
              : String(
                  machineResult.data
                    .year,
                ),
          registration:
            machineResult.data
              .registration ?? "",
          serialNumber:
            machineResult.data
              .serial_number ?? "",
          hours:
            machineResult.data.hours ===
              null ||
            machineResult.data.hours ===
              undefined
              ? ""
              : String(
                  machineResult.data
                    .hours,
                ),
          usageProfile:
            machineResult.data.usage_profile ?? "medium",
          estimatedHoursPerWeek: String(
            machineResult.data.estimated_hours_per_week ?? 25,
          ),
          notes:
            machineResult.data.notes ??
            "",
        });
      } else {
        setMachine(null);
      }

    }catch(e){setMachine(null);setCustomer(null);setErrorMessage(e&&typeof e==="object"&&"message" in e?String(e.message):"Unable to load machine.");}
    finally{setIsLoading(false);}
  },[companyId,customerId,machineId,scope]);
  useEffect(()=>{void loadMachineProfile();},[loadMachineProfile]);
  const loadHours=useCallback(async()=>{
    if(!companyId||!machine||!customer)return;
    setHoursLoading(true);setHistoryError("");
    try{
      const {data,error,count}=await supabase.from("machine_hour_readings").select("id,hours,reading_date,source,notes,created_at",{count:"exact"}).eq("machine_id",machineId).eq("company_id",companyId).order("reading_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
      if(error)throw error;
      setHistoryCount(count);setHourReadings((data??[]).map(r=>({id:r.id,hours:Number(r.hours),readingDate:r.reading_date,source:r.source??"manual",notes:r.notes??"",createdAt:r.created_at??""})));
    }catch(e){setHourReadings([]);setHistoryCount(null);setHistoryError(e&&typeof e==="object"&&"message" in e?String(e.message):"Unable to load hour history.");}
    finally{setHoursLoading(false);}
  },[companyId,machineId,machine,customer]);
  useEffect(()=>{if(tab==="hours")void loadHours();},[tab,loadHours]);
  async function verifyWorkspace(){
    if(!canEdit||!branchId)throw new Error("Machine editing is unavailable in this workspace.");
    const response=await fetch("/api/auth/company-context",{cache:"no-store"});
    const ctx=await response.json();
    if(!response.ok||ctx.activeCompany?.id!==companyId||ctx.activeBranchId!==userState.activeBranchId||!ctx.user?.permissions?.includes("machines.edit")||!ctx.branchAccess?.accessibleOperationalBranchIds?.includes(branchId))throw new Error("Workspace or permissions changed. Refresh before saving.");
  }
  function openEditForm() {
    if (!machine || !canEdit) {
      return;
    }

    setMachineForm({
      make: machine.make,
      model: machine.model,
      machineType:
        machine.machineType,
      year: machine.year,
      registration:
        machine.registration,
      serialNumber:
        machine.serialNumber,
      hours: machine.hours,
      usageProfile: machine.usageProfile,
      estimatedHoursPerWeek: machine.estimatedHoursPerWeek,
      notes: machine.notes,
    });

    setSaveError("");
    setShowEditForm(true);
  }

  function closeEditForm() {
    if (isSaving) {
      return;
    }

    setShowEditForm(false);
    setSaveError("");
  }

  function updateMachineForm(
    field: keyof MachineForm,
    value: string,
  ) {
    setMachineForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleEditSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if(lock.current||!canEdit)return;
    if(!machineForm.make.trim()||!machineForm.model.trim()){setSaveError("Machine make and model are required.");return;}
    const validation=validMachineFields(machineForm.year,"",machineForm.estimatedHoursPerWeek);
    if(validation){setSaveError(validation);return;}
    lock.current=true;setIsSaving(true);setSaveError("");
    try{
      await verifyWorkspace();
      const {data,error}=await supabase.from("machines").update({make:machineForm.make.trim(),model:machineForm.model.trim(),machine_type:machineForm.machineType,year:machineForm.year.trim()?Number(machineForm.year):null,registration:machineForm.registration.trim().toUpperCase(),serial_number:machineForm.serialNumber.trim(),usage_profile:machineForm.usageProfile,estimated_hours_per_week:Number(machineForm.estimatedHoursPerWeek),notes:machineForm.notes.trim()}).eq("id",machineId).eq("customer_id",customerId).eq("company_id",companyId).eq("branch_id",branchId).select("id").maybeSingle();
      if(error||!data)throw new Error(error?.message||"No matching machine was updated.");
      setShowEditForm(false);await loadMachineProfile();
    }catch(e){setSaveError(e instanceof Error?e.message:"Unable to update machine.");}
    finally{lock.current=false;setIsSaving(false);}
  }

  function openHourForm() {
    if(!canEdit||hourUncertain)return;
    setHourForm({
      hours: machine?.hours ?? "",
      readingDate:
        getTodayDate(),
      source: "manual",
      notes: "",
    });

    setHourError("");
    setShowHourForm(true);
  }

  function closeHourForm() {
    if (isSavingHours) {
      return;
    }

    setShowHourForm(false);
    setHourError("");
  }

  function updateHourForm(
    field: keyof HourReadingForm,
    value: string,
  ) {
    setHourForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  async function handleHourSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if(lock.current||!canEdit||hourUncertain)return;
    lock.current=true;setIsSavingHours(true);setHourError("");
    let attempted=false,historySaved=false;
    try{
      await verifyWorkspace();
      const {data:fresh,error:machineError}=await supabase.from("machines").select("id,hours").eq("id",machineId).eq("customer_id",customerId).eq("company_id",companyId).eq("branch_id",branchId).maybeSingle();
      if(machineError||!fresh)throw new Error(machineError?.message||"Machine is no longer available.");
      const {data:latest,error:latestError}=await supabase.from("machine_hour_readings").select("hours,reading_date").eq("machine_id",machineId).eq("company_id",companyId).order("reading_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
      if(latestError)throw new Error(latestError.message);
      const validation=validateHourReading({hours:hourForm.hours,date:hourForm.readingDate,currentHours:fresh.hours,latest:latest?{hours:Number(latest.hours),date:latest.reading_date}:null,today:getTodayDate()});
      if(validation)throw new Error(validation);
      const newHours=Number(hourForm.hours);
      attempted=true;
      const {data:inserted,error:insertError}=await supabase.from("machine_hour_readings").insert({company_id:companyId,machine_id:machineId,hours:newHours,reading_date:hourForm.readingDate,source:hourForm.source,notes:hourForm.notes.trim()||null}).select("id").single();
      if(insertError||!inserted)throw new Error(insertError?.message||"Reading ID was not returned.");
      historySaved=true;
      let q=supabase.from("machines").update({hours:newHours}).eq("id",machineId).eq("customer_id",customerId).eq("company_id",companyId).eq("branch_id",branchId);
      q=fresh.hours===null?q.is("hours",null):q.eq("hours",fresh.hours);
      const {data:updated,error:updateError}=await q.select("id").maybeSingle();
      if(updateError||!updated)throw new Error(updateError?.message||"Machine meter changed concurrently.");
      setShowHourForm(false);setHourForm(emptyHourReadingForm);setTab("hours");await loadMachineProfile();
    }catch(e){setHourUncertain(attempted);setHourError((historySaved?"History saved but current meter update is unconfirmed. ":"")+(e instanceof Error?e.message:"Unable to save reading.")+(attempted?" Review history and current meter before retrying; refresh after review.":""));}
    finally{lock.current=false;setIsSavingHours(false);}
  }

  if (
    isLoading ||
    companyLoading
  ) {
    return (
      <main className="p-6 lg:p-8">
        <Card className="p-10 text-center">
          <p className="font-semibold text-slate-700">
            Loading machine...
          </p>
        </Card>
      </main>
    );
  }

  if (!machine || !customer) {
    return (
      <main className="p-6 lg:p-8">
        <Card className="p-8 text-center">
          <h1 className="text-2xl font-bold">
            Machine not found
          </h1>

          <p className="mt-2 text-slate-500">
            This machine could not be found for the selected customer.
          </p>

          {errorMessage && (
            <p className="mt-3 text-sm text-red-700">
              {errorMessage}
            </p>
          )}

          <Link
            href={`/customers/${customerId}`}
            className="mt-5 inline-block font-semibold text-[#176b4d] hover:underline"
          >
            ← Back to customer
          </Link>
        </Card>
      </main>
    );
  }

  const tabs=[["overview","Overview"],["history","History & diagnostics"],["hours","Hours"],...(canService?[["service","Service"]]:[]),...(canEdit?[["passport","Digital passport"]]:[])];
  return (
    <main className="w-full min-w-0 space-y-4 p-4 sm:p-6 lg:p-8">
      <MachineHeader customer={customer} machine={machine} onEdit={canEdit?openEditForm:undefined} onRecordHours={canEdit&&!hourUncertain?openHourForm:undefined}
        newQuoteHref={office&&userState.enabledFeatures.includes("quotes")&&userState.permissions.includes("quotes.manage")?`/quotes/new?scope=service&customerId=${customerId}&machineId=${machineId}`:undefined}
        newJobHref={office&&userState.enabledFeatures.includes("jobs")&&userState.permissions.includes("jobs.edit")?`/jobs/new?customerId=${customerId}&machineId=${machineId}`:undefined}/>
      {errorMessage&&<p role="alert" className="text-red-700 dark:text-red-300">{errorMessage}</p>}
      {hourUncertain&&<p role="alert" className="text-amber-700">A meter update needs review. Check Hours before recording another reading.</p>}
      <nav aria-label="Machine workspace" className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">{tabs.map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)} className={recordControl+(tab===id?" border-emerald-600 font-bold ring-1 ring-emerald-600":"")}>{label}</button>)}</nav>
      {tab==="overview"&&<><div className="grid gap-4 xl:grid-cols-3"><MachineDetails machine={machine}/><MachineNotes notes={machine.notes}/></div><div className="grid gap-3 sm:grid-cols-2"><button className={recordControl+" text-left"} onClick={()=>setTab("hours")}>Meter history · {hourLabel(machine.hours)} →</button><button className={recordControl+" text-left"} onClick={()=>setTab("history")}>Service jobs & diagnostics →</button></div></>}
      {tab==="history"&&<div className="space-y-4"><MachineInsightsLinks customerId={customer.id} machineId={machine.id}/>{canHistory(userState,"jobs")&&<RecordHistory user={userState} customerId={customerId} machineId={machineId} kind="jobs"/>}{canHistory(userState,"quotes")&&<RecordHistory user={userState} customerId={customerId} machineId={machineId} kind="quotes"/>}</div>}
      {tab==="hours"&&(hoursLoading?<p role="status">Loading hour history…</p>:historyError?<div role="alert"><p>{historyError}</p><button className={recordControl} onClick={loadHours}>Retry</button></div>:<HourHistory readings={hourReadings} total={historyCount} onRecordHours={canEdit&&!hourUncertain?openHourForm:undefined}/>)}
      {tab==="service"&&canService&&<ServiceProgrammesPanel companyId={companyId} customerId={customer.id} machineId={machine.id} machineMake={machine.make} machineModel={machine.model} currentHours={Number(machine.hours||0)} estimatedHoursPerWeek={Number(machine.estimatedHoursPerWeek||0)} canManage={canManageService} branchId={branchId??""} canCreateJob={canManageService&&userState.permissions.includes("jobs.edit")&&userState.enabledFeatures.includes("jobs")}/>}
      {tab==="passport"&&canEdit&&<div className="space-y-4"><MachineQrSticker customerId={customerId} machineId={machineId} make={machine.make} model={machine.model} companyLabel={userState.activeCompany?.name||"Your company"} companyId={companyId}/><div className="grid gap-4 xl:grid-cols-2"><OperatorPinManager machineId={machineId}/><OperatorReportsPanel machineId={machineId}/></div></div>}
      {showEditForm && (
        <EditMachineModal
          form={machineForm}
          isSaving={isSaving}
          errorMessage={saveError}
          onChange={
            updateMachineForm
          }
          onClose={closeEditForm}
          onSubmit={
            handleEditSubmit
          }
        />
      )}

      {showHourForm && (
        <RecordHoursModal
          machine={machine}
          form={hourForm}
          isSaving={isSavingHours}
          blocked={hourUncertain}
          errorMessage={hourError}
          onChange={
            updateHourForm
          }
          onClose={closeHourForm}
          onSubmit={
            handleHourSubmit
          }
        />
      )}
    </main>
  );
}
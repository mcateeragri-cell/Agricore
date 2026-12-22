"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Camera, ClipboardCheck, Clock, Package, Wrench, RefreshCw } from "lucide-react";
import PartPicker, {type StockChoice} from "@/Components/technician/PartPicker";
import { isTerminalJob, validPartQuantity } from "@/lib/technician-workday";
import { getOfflineQueueItems } from "@/lib/offline/technician-offline";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import OfflineStatus from "@/Components/offline/offline-status";
import SyncCentre from "@/Components/offline/sync-centre";
import { offlineFetch } from "@/lib/offline/technician-offline";

import CompletionWizard, {
  type CompletionForm,
  type JobCompletion,
} from "@/Components/technician/CompletionWizard";

import CustomerCard from "@/Components/technician/CustomerCard";
import JobHeader from "@/Components/technician/JobHeader";
import JobWorkflow from "@/Components/technician/JobWorkFlow";
import MachineQuickView from "@/Components/technician/MachineQuickView";
import RouteActions from "@/Components/technician/RouteActions";
import LabourCard from "@/Components/technician/LabourCard";
import PartsCard from "@/Components/technician/PartsCard";
import PhotosCard from "@/Components/technician/PhotosCard";
import PhotoViewer, {
  type TechnicianJobPhoto,
} from "@/Components/technician/PhotoViewer";
import QuickActions from "@/Components/technician/QuickActions";
import ServiceChecklistCard from "@/Components/technician/ServiceChecklistCard";
import TravelCard from "@/Components/technician/TravelCard";
import { supabase } from "@/lib/supabase";

import type {
  TechnicianJobAction,
  TechnicianJobActionResponse,
  TechnicianJobDetailResponse,
  TechnicianServiceChecklistItem,
} from "@/types/technician";

type FieldOperationsFeatures = {
  gpsEnabled: boolean;
  returnJourneyEnabled: boolean;
  dispatchLocationEnabled: boolean;
  automaticStatusEnabled: boolean;
  travelTimeEnabled: boolean;
  travelCostingEnabled: boolean;
  jobTimelineEnabled: boolean;
  technicianSummaryEnabled: boolean;
};

const DEFAULT_FIELD_FEATURES: FieldOperationsFeatures = {
  gpsEnabled: false,
  returnJourneyEnabled: false,
  dispatchLocationEnabled: false,
  automaticStatusEnabled: true,
  travelTimeEnabled: true,
  travelCostingEnabled: false,
  jobTimelineEnabled: true,
  technicianSummaryEnabled: false,
};

type TechnicianStockItem = {
  id: string;
  partNumber: string;
  description: string;
  category: string;
  manufacturer: string;
  supplier: string;
  unitCost: number;
  unitPrice: number;
  quantityInStock: number;
  minimumStock: number;
  location: string;
  barcode: string;
  lowStock: boolean;
};

type TechnicianJobPart = {
  id: string;
  jobId: string;
  stockItemId: string | null;
  quantity: number;
  partNumber: string;
  description: string;
  unitCost: number;
  unitPrice: number;
  supplier: string;
  notes: string;
  lineCost: number;
  lineTotal: number;
  createdAt: string;
  updatedAt: string;
};

type TechnicianPartsResponse = {
  parts: TechnicianJobPart[];
  stockItems: TechnicianStockItem[];
  partsTotal: number;
};

type TechnicianPhotosResponse = {
  photos: TechnicianJobPhoto[];
  photoCount: number;
  maximumPhotos: number;
  remainingPhotos: number;
};

type CompletionResponse = {
  completion: JobCompletion | null;
};

type SaveCompletionResponse = {
  success: boolean;
  message: string;
  completion: JobCompletion;
};

const EMPTY_COMPLETION_FORM: CompletionForm = {
  diagnosis: "",
  workCarriedOut: "",

  customerName: "",
  customerPosition: "",
  customerConfirmation: false,

  signatureDataUrl: null,
  signatureStoragePath: null,

  machineTested: false,
  guardsFitted: false,
  areaLeftTidy: false,
  customerInstructed: false,
  photosChecked: false,
  partsChecked: false,
  labourChecked: false,

  technicianNotes: "",
};

export default function TechnicianJobPage() {
  const params = useParams<{ id: string }>();
  return <TechnicianJobWorkspace key={params.id} jobId={params.id}/>;
}

function TechnicianJobWorkspace({jobId}:{jobId:string}) {
  const [section,setSection]=useState<"overview"|"time"|"parts"|"photos"|"finish">("overview");
  const [timeVisited,setTimeVisited]=useState(false);
  useEffect(()=>{if(section==="time")setTimeVisited(true);},[section]);
  const [picker,setPicker]=useState<"add"|TechnicianJobPart|null>(null);
  const [partBusy,setPartBusy]=useState(false);
  const [travelBusy,setTravelBusy]=useState(false);
  const [partError,setPartError]=useState("");
  const [completionLoaded,setCompletionLoaded]=useState(false);
  const [cached,setCached]=useState(false);
  const [online,setOnline]=useState(true);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);update();window.addEventListener("online",update);window.addEventListener("offline",update);return()=>{window.removeEventListener("online",update);window.removeEventListener("offline",update);};},[]);
  const [detailsLoading,setDetailsLoading]=useState(false);
  const [checklistDirty,setChecklistDirty]=useState(false);
  const [draftDirty,setDraftDirty]=useState(false);
  const [draftInitialised,setDraftInitialised]=useState(false);
  const mutationLock=useRef(false);
  const [uncertain,setUncertain]=useState(false);

  const [jobData, setJobData] =
    useState<TechnicianJobDetailResponse | null>(null);

  const [partsData, setPartsData] =
    useState<TechnicianPartsResponse | null>(null);

  const [photosData, setPhotosData] =
    useState<TechnicianPhotosResponse | null>(null);

  const [completion, setCompletion] =
    useState<JobCompletion | null>(null);

  const [completionForm, setCompletionForm] =
    useState<CompletionForm>(
      EMPTY_COMPLETION_FORM,
    );

  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] =
    useState<TechnicianJobAction | null>(null);

  const [uploadingPhotos, setUploadingPhotos] =
    useState(false);

  const cameraInputRef =
    useRef<HTMLInputElement | null>(null);

  const libraryInputRef =
    useRef<HTMLInputElement | null>(null);

  const [completionSaving, setCompletionSaving] =
    useState(false);

  const [serviceChecklist, setServiceChecklist] =
    useState<TechnicianServiceChecklistItem[]>([]);

  const [checklistSaving, setChecklistSaving] =
    useState(false);

  const [completionSubmitting, setCompletionSubmitting] =
    useState(false);

  const [travelRefreshToken, setTravelRefreshToken] =
    useState(0);

  const [fieldFeatures, setFieldFeatures] =
    useState<FieldOperationsFeatures>(DEFAULT_FIELD_FEATURES);

  const [completionOpen, setCompletionOpen] =
    useState(false);

  const [completionStep, setCompletionStep] =
    useState(1);

  const [selectedPhoto, setSelectedPhoto] =
    useState<TechnicianJobPhoto | null>(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [completionError, setCompletionError] =
    useState("");

  const loadJob = useCallback(async () => {
    const response = await authenticatedFetch(
      `/api/technician/jobs/${jobId}`,
      {
        cache: "no-store",
      },
    );

    const result: unknown = await readJson(response);

    if (!response.ok) {
      throw new Error(
        getApiError(
          result,
          "Unable to load technician job.",
        ),
      );
    }

    const loadedJob =
      result as TechnicianJobDetailResponse;

    setJobData(loadedJob);
    if(response.headers.get("X-AgriCore-Offline")==="cache")setCached(true);
    setServiceChecklist(
      loadedJob.job.serviceChecklist ?? [],
    );

    try { const featuresResponse = await authenticatedFetch(
      "/api/settings/field-operations",
      { cache: "no-store" },
    );
    if (featuresResponse.ok) {
      const featuresBody = await readJson(featuresResponse) as { settings?: FieldOperationsFeatures };
      if (featuresBody.settings) setFieldFeatures(featuresBody.settings);
    } } catch { /* Feature settings unavailable: keep conservative defaults. */ }
  }, [jobId]);

  const loadParts = useCallback(async () => {
    const response = await authenticatedFetch(
      `/api/technician/jobs/${jobId}/parts`,
      {
        cache: "no-store",
      },
    );

    const result: unknown = await readJson(response);

    if (!response.ok) {
      throw new Error(
        getApiError(
          result,
          "Unable to load job parts.",
        ),
      );
    }

    if(response.headers.get("X-AgriCore-Offline")==="cache")setCached(true);
    setPartsData(
      result as TechnicianPartsResponse,
    );
  }, [jobId]);

  const loadPhotos = useCallback(async () => {
    const response = await authenticatedFetch(
      `/api/technician/jobs/${jobId}/photos`,
      {
        cache: "no-store",
      },
    );

    const result: unknown = await readJson(response);

    if (!response.ok) {
      throw new Error(
        getApiError(
          result,
          "Unable to load job photos.",
        ),
      );
    }

    if(response.headers.get("X-AgriCore-Offline")==="cache")setCached(true);
    setPhotosData(
      result as TechnicianPhotosResponse,
    );
  }, [jobId]);

  const loadCompletion = useCallback(async () => {
    const response = await authenticatedFetch(
      `/api/technician/jobs/${jobId}/complete`,
      {
        cache: "no-store",
      },
    );

    const result: unknown = await readJson(response);

    if (!response.ok) {
      throw new Error(
        getApiError(
          result,
          "Unable to load job completion.",
        ),
      );
    }

    const completionResult =
      result as CompletionResponse;

    if(response.headers.get("X-AgriCore-Offline")==="cache")setCached(true);
    setCompletionLoaded(true);
    setCompletion(completionResult.completion);

    if (completionResult.completion) {
      setCompletionForm(
        formFromCompletion(
          completionResult.completion,
        ),
      );
      setDraftInitialised(true);
      setDraftDirty(false);
    }
  }, [jobId]);

  const loadPage = useCallback(async () => {
    setLoading(true); setDetailsLoading(true); setError(""); setCached(false); setCompletionLoaded(false);
    setPartsData(null);setPhotosData(null);
    const jobPromise = loadJob().catch(e=>{setError(getErrorMessage(e));setJobData(null);}).finally(()=>setLoading(false));
    const results = await Promise.allSettled([jobPromise,loadParts(),loadPhotos(),loadCompletion()]);
    const failed=results.slice(1).map((r,i)=>r.status==="rejected"?["Parts","Photos","Completion"][i]:null).filter(Boolean);
    if(failed.length)setError("Unable to load "+failed.join(", ")+". Refresh before updating or submitting.");
    setDetailsLoading(false);
  },[loadCompletion,loadJob,loadParts,loadPhotos]);
  useEffect(()=>{void loadPage();},[loadPage]);
  useEffect(()=>{
    if(!draftDirty&&!checklistDirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return()=>window.removeEventListener("beforeunload",warn);
  },[draftDirty,checklistDirty]);

  const elapsedTime = useElapsedTime(
    jobData?.runningLabour?.startTime ?? null,
  );

  const assignmentStatus = normalise(
    jobData?.assignment.status ?? "",
  );

  const completionStatus = normalise(
    completion?.status ?? "",
  );

  const completed = isTerminalJob(jobData?.job.status??"",assignmentStatus,completionStatus);
  // A returned completion can be amended even when the original job is marked completed.
  const readOnly = !completionLoaded || (completed && !(completionStatus==="rejected" && normalise(jobData?.job.status??"")==="completed"));
  const recordsReady = completionLoaded && !!partsData && !!photosData && !detailsLoading;
  const liveBlocked = !online || cached || uncertain || !recordsReady;
  const busy = travelBusy || actionBusy!==null || partBusy || uploadingPhotos || checklistSaving || completionSaving || completionSubmitting;

  const travelling =
    assignmentStatus === "travelling";

  const arrived =
    assignmentStatus === "confirmed";

  const working =
    assignmentStatus === "in_progress" ||
    Boolean(jobData?.runningLabour);

  const combinedLabourEntries = useMemo(() => {
    if (!jobData) {
      return [];
    }

    const entries = [...jobData.labourEntries];

    if (
      jobData.runningLabour &&
      !entries.some(
        (entry) =>
          entry.id === jobData.runningLabour?.id,
      )
    ) {
      entries.unshift(jobData.runningLabour);
    }

    return entries;
  }, [jobData]);

  async function performAction(
    action: Exclude<
      TechnicianJobAction,
      "complete_job"
    >,
  ) {
    if(readOnly || liveBlocked || travelBusy || mutationLock.current || checklistDirty)return;
    if(!navigator.onLine){setError("Connect to record live time or travel.");return;}
    mutationLock.current=true;
    setActionBusy(action);
    clearMessages();

    try {
      const location =
        fieldFeatures.gpsEnabled &&
        (action === "start_travel" || action === "arrive_on_site")
          ? await getCurrentLocation()
          : null;

      const response = await authenticatedFetch(
        `/api/technician/jobs/${jobId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action, location }),
        },
      );

      const result: unknown = await readJson(response);

      if (!response.ok) {
        throw new Error(
          getApiError(
            result,
            "Unable to update technician job.",
          ),
        );
      }

      const actionResult =
        result as TechnicianJobActionResponse;

      setSuccess(
        actionResult.message || "Job updated.",
      );

      if(action==="stop_labour"||action==="start_labour"){setCompletionForm(f=>({...f,labourChecked:false,signatureDataUrl:null,signatureStoragePath:null,customerConfirmation:false}));if(draftInitialised)setDraftDirty(true);}
      await loadJob();
      setTravelRefreshToken(v=>v+1);
    } catch (caughtError) {
      setUncertain(true);
      setError(getErrorMessage(caughtError)+" Check the recorded state and refresh before retrying.");
    } finally {
      mutationLock.current=false;
      setActionBusy(null);
    }
  }


  async function saveServiceChecklist() {
    if (!jobData?.job.isServiceJob || readOnly || mutationLock.current || uncertain) {
      return;
    }

    mutationLock.current=true;
    setChecklistSaving(true);
    clearMessages();

    try {
      const response = await authenticatedFetch(
        `/api/technician/jobs/${jobId}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "update_service_checklist",
            serviceChecklist,
          }),
        },
      );

      const result: unknown = await readJson(response);

      if (!response.ok) {
        throw new Error(
          getApiError(
            result,
            "Unable to save the service checklist.",
          ),
        );
      }

      setSuccess(
        getApiMessage(result, "Service checklist saved."),
      );
      setChecklistDirty(false);
      if(response.status!==202)await loadJob();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally {
      mutationLock.current=false;
      setChecklistSaving(false);
    }
  }

  function openCompletionWizard() {
    if (!jobData || readOnly || !recordsReady) {
      return;
    }

    if(draftInitialised){setCompletionError("");setCompletionOpen(true);return;}
    const existingForm = completion
      ? formFromCompletion(completion)
      : {
          ...EMPTY_COMPLETION_FORM,
          diagnosis: jobData.job.diagnosis,
          workCarriedOut:
            jobData.job.workCarriedOut,
          customerName:
            jobData.customer?.contactName ?? "",
        };

    setCompletionForm(existingForm);
    setDraftInitialised(true);
    setCompletionStep(1);
    setCompletionError("");
    setCompletionOpen(true);
  }

  async function saveCompletion(
    action: "save_draft" | "submit",
  ) {
    if(readOnly||travelBusy||mutationLock.current||!recordsReady||uncertain)return;
    if(action==="submit"){
      if(liveBlocked||!navigator.onLine||jobData?.runningLabour||checklistDirty){setCompletionError("Refresh live records, save the checklist and stop the labour timer before submission.");return;}
      try{if((await getOfflineQueueItems()).length>0){setCompletionError("Resolve saved offline changes in Sync Centre before final submission.");return;}}catch{setCompletionError("Unable to check offline changes. Reopen the workday and review Sync Centre.");return;}
      if(mutationLock.current)return;
    }
    if (action === "submit") {
      const confirmed = window.confirm(
        "Submit this completed job for office review?",
      );

      if (!confirmed) {
        return;
      }

      setCompletionSubmitting(true);
    } else {
      setCompletionSaving(true);
    }

    mutationLock.current=true;
    setCompletionError("");
    setError("");
    setSuccess("");

    try {
      const completionLocation =
        action === "submit" && fieldFeatures.gpsEnabled
          ? await getCurrentLocation()
          : null;

      const response = await authenticatedFetch(
        `/api/technician/jobs/${jobId}/complete`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action,
            ...completionForm,
            location: completionLocation,
          }),
        },
      );

      const result: unknown = await readJson(response);

      if (!response.ok) {
        throw new Error(
          getApiError(
            result,
            "Unable to save job completion.",
          ),
        );
      }

      const queued =
        typeof result === "object" &&
        result !== null &&
        "queued" in result &&
        result.queued === true;

      if (queued) {
        setDraftDirty(false);
        setSuccess(
          getApiMessage(
            result,
            "Completion saved on this device and queued for sync.",
          ),
        );
        if (action === "submit") {
          setCompletionOpen(false);
          setCompletionStep(1);
        }
        return;
      }

      const completionResult =
        result as SaveCompletionResponse;

      setCompletion(
        completionResult.completion,
      );

      setCompletionForm(
        formFromCompletion(
          completionResult.completion,
        ),
      );

      setDraftDirty(false);
      setSuccess(completionResult.message);

      if (action === "submit") {
        setCompletionOpen(false);
        setCompletionStep(1);

        const recordReturnJourney =
          fieldFeatures.travelTimeEnabled &&
          fieldFeatures.returnJourneyEnabled
            ? window.confirm(
                "Job submitted. Do you want to start a return journey now?",
              )
            : false;

        if (recordReturnJourney) {
          const returnLocation = fieldFeatures.gpsEnabled
            ? await getCurrentLocation()
            : null;

          const travelResponse =
            await authenticatedFetch(
              `/api/technician/jobs/${jobId}/travel`,
              {
                method: "POST",
                headers: {
                  "Content-Type":
                    "application/json",
                },
                body: JSON.stringify({
                  action: "start",
                  direction: "return",
                  startLatitude:
                    returnLocation?.latitude ?? null,
                  startLongitude:
                    returnLocation?.longitude ?? null,
                }),
              },
            );

          const travelResult: unknown =
            await readJson(travelResponse);

          if (!travelResponse.ok) {
            setError(
              getApiError(
                travelResult,
                "The job was submitted, but the return journey could not be started.",
              ),
            );
          } else {
            setSuccess(
              "Job submitted and return journey started.",
            );
          }
        }

        setTravelRefreshToken(
          (current) => current + 1,
        );

        await Promise.all([
          loadJob(),
          loadCompletion(),
        ]);
      }
    } catch (caughtError) {
      setCompletionError(
        getErrorMessage(caughtError)+" Check whether the record was saved before retrying.",
      );
      if(action==="submit")setUncertain(true);
    } finally {
      mutationLock.current=false;
      setCompletionSaving(false);
      setCompletionSubmitting(false);
    }
  }

  async function searchStock(query:string):Promise<StockChoice[]>{
    if(!navigator.onLine)throw new Error("Connect to search current stock.");
    const response=await authenticatedFetch(`/api/technician/jobs/${jobId}/parts?q=${encodeURIComponent(query)}`,{cache:"no-store"});
    const result=await readJson(response);
    if(!response.ok||response.headers.get("X-AgriCore-Offline")==="cache")throw new Error(getApiError(result,"Live stock search unavailable."));
    return (result as TechnicianPartsResponse).stockItems;
  }
  async function savePart(choice:StockChoice|null,quantity:number){
    if(readOnly||liveBlocked||mutationLock.current||!navigator.onLine||!picker)return false;
    if(!validPartQuantity(String(quantity),picker==="add"?choice?.quantityInStock:undefined)||(picker==="add"&&!choice))return false;
    const edit=picker!=="add"?picker:null;
    mutationLock.current=true;setPartBusy(true);setPartError("");clearMessages();
    try{
      const response=await authenticatedFetch(`/api/technician/jobs/${jobId}/parts${edit?"/"+encodeURIComponent(edit.id):""}`,{
        method:edit?"PATCH":"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(edit?{quantity,notes:edit.notes}:{stockItemId:choice!.id,quantity})
      });
      const result=await readJson(response);
      if(!response.ok)throw new Error(getApiError(result,"Part update failed."));
      setSuccess(getApiMessage(result,"Part saved."));
      setCompletionForm(f=>({...f,partsChecked:false,signatureDataUrl:null,signatureStoragePath:null,customerConfirmation:false}));if(draftInitialised)setDraftDirty(true);
      await loadParts();return true;
    }catch(e){setUncertain(true);setPartError(getErrorMessage(e)+" Check the parts register and stock before retrying. Refresh when verified.");return false;}
    finally{mutationLock.current=false;setPartBusy(false);}
  }
  async function deletePart(part:TechnicianJobPart){
    if(readOnly||liveBlocked||mutationLock.current||!navigator.onLine||!window.confirm(`Remove ${part.description} from this job?`))return;
    mutationLock.current=true;setPartBusy(true);clearMessages();
    try{
      const response=await authenticatedFetch(`/api/technician/jobs/${jobId}/parts/${encodeURIComponent(part.id)}`,{method:"DELETE"});
      const result=await readJson(response);if(!response.ok)throw new Error(getApiError(result,"Unable to remove part."));
      setSuccess(getApiMessage(result,"Part removed."));setCompletionForm(f=>({...f,partsChecked:false,signatureDataUrl:null,signatureStoragePath:null,customerConfirmation:false}));if(draftInitialised)setDraftDirty(true);await loadParts();
    }catch(e){setUncertain(true);setError(getErrorMessage(e)+" Check the record and stock before retrying.");}
    finally{mutationLock.current=false;setPartBusy(false);}
  }

  async function uploadPhotos(files: FileList) {
    if (readOnly || liveBlocked || mutationLock.current || !navigator.onLine || files.length === 0) {
      return;
    }

    const maximum =
      photosData?.maximumPhotos ?? 10;

    const remaining =
      photosData?.remainingPhotos ??
      Math.max(
        0,
        maximum -
          (photosData?.photos.length ?? 0),
      );

    const selectedFiles = Array.from(files)
      .filter((file) =>
        file.type.startsWith("image/"),
      )
      .slice(0, remaining);

    if (selectedFiles.length === 0) {
      setError(
        remaining === 0
          ? `This job already has the maximum of ${maximum} photos.`
          : "Select a valid image file.",
      );
      return;
    }

    mutationLock.current=true;
    setUploadingPhotos(true);
    clearMessages();

    let uploaded = 0;

    try {
      for (const file of selectedFiles) {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("caption", "");

        const response = await authenticatedFetch(
          `/api/technician/jobs/${jobId}/photos`,
          {
            method: "POST",
            body: formData,
          },
        );

        const result: unknown =
          await readJson(response);

        if (!response.ok) {
          throw new Error(
            getApiError(
              result,
              `Unable to upload ${file.name}.`,
            ),
          );
        }

        uploaded += 1;
      }

      setSuccess(
        `${uploaded} photo${
          uploaded === 1 ? "" : "s"
        } uploaded successfully.`,
      );

      setCompletionForm(f=>({...f,photosChecked:false,signatureDataUrl:null,signatureStoragePath:null,customerConfirmation:false}));if(draftInitialised)setDraftDirty(true);
      await loadPhotos();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));

      setUncertain(true);
      if(uploaded>0)await loadPhotos().catch(()=>undefined);
    } finally {
      mutationLock.current=false;
      setUploadingPhotos(false);
    }
  }

  async function deletePhoto(
    photo: TechnicianJobPhoto,
  ) {
    if (readOnly || liveBlocked || mutationLock.current || !navigator.onLine) {
      return;
    }

    const confirmed = window.confirm(
      "Delete this job photo?",
    );

    if (!confirmed) {
      return;
    }

    mutationLock.current=true;
    setUploadingPhotos(true);
    clearMessages();

    try {
      const response = await authenticatedFetch(
        `/api/technician/jobs/${jobId}/photos/${photo.id}`,
        {
          method: "DELETE",
        },
      );

      const result: unknown = await readJson(response);

      if (!response.ok) {
        throw new Error(
          getApiError(
            result,
            "Unable to delete the photo.",
          ),
        );
      }

      setSelectedPhoto(null);

      setSuccess(
        getApiMessage(result, "Photo deleted."),
      );

      setCompletionForm(f=>({...f,photosChecked:false,signatureDataUrl:null,signatureStoragePath:null,customerConfirmation:false}));if(draftInitialised)setDraftDirty(true);
      await loadPhotos();
    } catch (caughtError) {
      setError(getErrorMessage(caughtError));
    } finally{mutationLock.current=false;setUploadingPhotos(false);}
  }

  function clearMessages() {
    setError("");
    setSuccess("");
    setCompletionError("");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-transparent px-4 py-20 text-center">
        <p className="font-semibold text-slate-600">
          Loading technician job…
        </p>
      </main>
    );
  }

  if (!jobData) {
    return (
      <main className="min-h-screen bg-transparent px-4 py-6">
        <div className="mx-auto max-w-2xl">
          <Link
            href="/technician"
            className="font-bold text-[#103d2e]"
          >
            Back to workday
          </Link>

          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-6 font-semibold text-red-800">
            {error || "Unable to load job."}
          </div>
        </div>
      </main>
    );
  }

  const partRows =
    partsData?.parts.map((part) => ({
      id: part.id,
      partNumber: part.partNumber,
      description: part.description,
      quantity: part.quantity,
      unitPrice: part.unitPrice,
    })) ?? [];

  return (
    <main className="min-h-screen bg-transparent">
      <OfflineStatus />
      <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6">
        <Link
          href="/technician"
          onClick={e=>{if((draftDirty||checklistDirty)&&!window.confirm("Leave with unsaved job changes?"))e.preventDefault();}}
          className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
        >
          <ArrowLeft size={16}/> Back to workday
        </Link>

        <div className="mt-4">
          <JobHeader
            jobNumber={jobData.job.jobNumber}
            customerName={
              jobData.customer?.name ??
              "Customer not recorded"
            }
            machineName={
              jobData.machine?.displayName ??
              "Machine not recorded"
            }
            scheduledStart={
              jobData.assignment.scheduledStart
            }
            scheduledEnd={
              jobData.assignment.scheduledEnd
            }
          />
        </div>

        <div className="sticky top-0 z-20 mt-3 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <nav aria-label="Job workspace" className="grid grid-cols-5 gap-1">
            {([{id:"overview",label:"Job",icon:Wrench},{id:"time",label:"Time",icon:Clock},{id:"parts",label:"Parts",icon:Package},{id:"photos",label:"Photos",icon:Camera},{id:"finish",label:"Finish",icon:ClipboardCheck}] as const).map(({id,label,icon:Icon})=><button type="button" key={id} aria-pressed={section===id} onClick={()=>setSection(id)} className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold ${section===id?"bg-emerald-700 text-white":"text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}><Icon size={19}/>{label}</button>)}
          </nav>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {(cached||!online)&&<span className="rounded-lg bg-amber-100 p-2 text-amber-900">Offline / saved records · only drafts and checklist can be saved until live refresh</span>}
          {detailsLoading&&<span role="status">Loading job records…</span>}
          {<button disabled={busy||detailsLoading} onClick={()=>{if((draftDirty||checklistDirty)&&!window.confirm("Refresh and discard unsaved edits?"))return;setDraftDirty(false);setChecklistDirty(false);setDraftInitialised(false);setUncertain(false);setPicker(null);void loadPage();}} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 font-semibold"><RefreshCw size={15}/> Refresh records</button>}
        </div>
        <JobWorkflow
          assignmentStatus={
            jobData.assignment.status
          }
          jobStatus={jobData.job.status}
          completionStatus={
            completion?.status ?? null
          }
        />

        {error ? (
          <Alert kind="error">{error}</Alert>
        ) : null}

        {success ? (
          <Alert kind="success">{success}</Alert>
        ) : null}

        <QuickActions
          showTravelControls={fieldFeatures.travelTimeEnabled}
          travelling={travelling}
          arrived={arrived}
          working={working}
          completed={completed || readOnly}
          busy={busy || liveBlocked || checklistDirty}
          hasRunningLabour={Boolean(
            jobData.runningLabour,
          )}
          elapsedTime={elapsedTime}
          partsCount={
            partsData?.parts.length ?? null
          }
          onStartTravel={() =>
            void performAction("start_travel")
          }
          onArrive={() =>
            void performAction("arrive_on_site")
          }
          onToggleLabour={() =>
            void performAction(
              jobData.runningLabour
                ? "stop_labour"
                : "start_labour",
            )
          }
          onOpenParts={()=>setSection("parts")}
          onComplete={()=>setSection("finish")}
        />
        <div hidden={section!=="overview"}>
        <section id="tech-job-fault" className="scroll-mt-24 mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">
            Reported fault
          </p>

          <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-slate-800 dark:text-slate-200">
            {jobData.job.faultReported ||
              "No fault description has been recorded."}
          </p>
        </section>


        <MachineQuickView machine={jobData.machine} />

        <RouteActions customer={jobData.customer} />

        <div className="mt-4"><SyncCentre /></div>

        {jobData.job.isServiceJob ? (
          <div id="tech-job-service" className="scroll-mt-24">
          <ServiceChecklistCard
            programmeName={jobData.job.serviceProgrammeName}
            items={serviceChecklist}
            readOnly={readOnly}
            saving={checklistSaving || busy}
            onChange={(items)=>{setServiceChecklist(items);setChecklistDirty(true);}}
            onSave={() => void saveServiceChecklist()}
          />
          </div>
        ) : null}

        <CustomerCard
          customer={jobData.customer}
          machine={jobData.machine}
        />

        {jobData.assignment.notes ? (
          <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">
              Scheduling notes
            </p>

            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
              {jobData.assignment.notes}
            </p>
          </section>
        ) : null}

        </div>
        <div hidden={section!=="time"}>
        {fieldFeatures.travelTimeEnabled && timeVisited ? (
        <div id="tech-job-travel" className="scroll-mt-24">
        <TravelCard
          jobId={jobId}
          disabled={liveBlocked||busy||checklistDirty||(!completed&&readOnly)}
          gpsEnabled={fieldFeatures.gpsEnabled}
          onBusy={setTravelBusy}
          onUncertain={()=>setUncertain(true)}
          completed={completed}
          refreshToken={travelRefreshToken}
          onChanged={async() => {if(!checklistDirty)await loadJob();}}
        />
        </div>
        ) : null}

        <div id="tech-job-labour" className="scroll-mt-24">

        <LabourCard
          runningLabour={
            jobData.runningLabour
          }
          labourEntries={combinedLabourEntries}
          elapsedTime={elapsedTime}
          busy={busy||liveBlocked||checklistDirty}
          completed={readOnly||completed}
          onToggleLabour={() =>
            void performAction(
              jobData.runningLabour
                ? "stop_labour"
                : "start_labour",
            )
          }
        />

        </div>

        </div>
        <div hidden={section!=="parts"}>
        <div
          id="technician-parts-used"
          className="scroll-mt-4"
        >
          {!partsData?<p className="p-4 text-sm">Parts unavailable. Refresh records.</p>:<PartsCard
            parts={partRows}
            readOnly={readOnly||liveBlocked||busy}
            onAddPart={()=>{setPartError("");setPicker("add");}}
            onEditPart={(displayPart) => {
              const fullPart =
                partsData?.parts.find(
                  (part) =>
                    part.id === displayPart.id,
                );

              if (fullPart) {
                setPartError("");setPicker(fullPart);
              }
            }}
            onDeletePart={(displayPart) => {
              const fullPart =
                partsData?.parts.find(
                  (part) =>
                    part.id === displayPart.id,
                );

              if (fullPart) {
                void deletePart(fullPart);
              }
            }}
          />}
        </div>
        </div>
        <div hidden={section!=="photos"}>
        <section id="tech-job-photos" className="scroll-mt-24 mt-4 rounded-2xl border border-white/50 bg-white/80 p-5 shadow-sm backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-900/75">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-300">
                Job photos
              </p>
              <h2 className="mt-1 text-lg font-bold text-slate-950 dark:text-white">
                Add photos from camera or library
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">
                Photos are attached to this job and remain available in the machine history.
              </p>
            </div>

            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {photosData?.photos.length ?? 0}
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={
                readOnly || liveBlocked || busy ||
                uploadingPhotos ||
                (photosData?.remainingPhotos ?? 1) <= 0
              }
              onClick={() =>
                cameraInputRef.current?.click()
              }
              className="min-h-16 rounded-2xl bg-[#0c4a3a] px-5 text-base font-bold text-white shadow-sm transition hover:bg-[#0a3f31] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {uploadingPhotos
                ? "Uploading…"
                : "Take photo"}
            </button>

            <button
              type="button"
              disabled={
                readOnly || liveBlocked || busy ||
                uploadingPhotos ||
                (photosData?.remainingPhotos ?? 1) <= 0
              }
              onClick={() =>
                libraryInputRef.current?.click()
              }
              className="min-h-16 rounded-2xl border border-slate-300 bg-white/90 px-5 text-base font-bold text-slate-900 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950/80 dark:text-white dark:hover:bg-slate-900"
            >
              Upload photos
            </button>
          </div>

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => {
              if (event.target.files) {
                void uploadPhotos(event.target.files);
              }

              event.target.value = "";
            }}
          />

          <input
            ref={libraryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(event) => {
              if (event.target.files) {
                void uploadPhotos(event.target.files);
              }

              event.target.value = "";
            }}
          />

          <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
            {photosData
              ? `${photosData.remainingPhotos} of ${photosData.maximumPhotos} photo spaces remaining`
              : "Photos will appear below after upload."}
          </p>
        </section>

        {photosData?<PhotosCard
          photos={photosData?.photos ?? []}
          uploading={uploadingPhotos}
          hideUpload
          readOnly={readOnly||liveBlocked||busy}
          onUpload={(files) =>
            void uploadPhotos(files)
          }
          onOpenPhoto={setSelectedPhoto}
          onDeletePhoto={(photo) =>
            void deletePhoto(photo)
          }
        />:<p className="p-4 text-sm">Photo records unavailable. Refresh records.</p>}

        </div>
        <div hidden={section!=="finish"}>
        <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><h2 className="text-lg font-bold">Review job for office</h2><div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">{[[partsData?.parts.length,"Parts"],[photosData?.photos.length,"Photos"],[combinedLabourEntries.filter(e=>e.entryStatus!=="running").length,"Labour entries"]].map(([count,label])=><div key={String(label)} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><p className="text-lg font-bold">{count??"—"}</p>{label}</div>)}</div>{jobData.runningLabour&&<p className="mt-3 text-sm text-amber-700">Stop the running labour timer before submitting.</p>}{checklistDirty&&<p className="mt-2 text-sm text-amber-700">Save the service checklist before submitting.</p>}<p className="mt-3 text-sm text-slate-500">Completion is sent for office review, not automatically invoiced.</p></section>
        {completion?.status === "rejected" &&
        completion.rejectionReason ? (
          <section className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-5">
            <p className="font-bold text-red-800">
              Completion returned by office
            </p>

            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-red-700">
              {completion.rejectionReason}
            </p>
          </section>
        ) : null}

        <button
          id="tech-job-completion"
          type="button"
          disabled={
            readOnly || !recordsReady || busy ||
            actionBusy !== null ||
            completionSaving ||
            completionSubmitting
          }
          onClick={openCompletionWizard}
          className="mt-4 min-h-14 w-full rounded-xl bg-emerald-600 px-5 py-4 text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          {completionStatus === "submitted"
            ? "Awaiting office review"
            : completionStatus === "approved"
              ? "Completion approved"
              : completionStatus === "rejected"
                ? "Amend and resubmit completion"
                : completionStatus === "draft"
                  ? "Continue completion draft"
                  : draftDirty?"Resume unsaved completion":"Complete job"}
        </button>

        <Link
          href={`/jobs/${jobData.job.id}`}
          onClick={e=>{if((draftDirty||checklistDirty)&&!window.confirm("Leave with unsaved job changes?"))e.preventDefault();}}
          className="mt-3 flex min-h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700"
        >
          Open full office job card
        </Link>
        </div>
      </div>

      {picker&&<><PartPicker key={picker==="add"?"add":picker.id} initial={partsData?.stockItems??[]} edit={picker==="add"?undefined:picker} busy={partBusy} blocked={uncertain} error={partError} onSearch={searchStock} onSave={savePart} onClose={()=>setPicker(null)}/></>}
      <PhotoViewer
        photo={selectedPhoto}
        onClose={() => setSelectedPhoto(null)}
      />

      <CompletionWizard
        open={completionOpen}
        step={completionStep}
        form={completionForm}
        completion={completion}
        saving={completionSaving}
        submitting={completionSubmitting}
        error={completionError}
        photoCount={
          photosData?.photos.length ?? 0
        }
        partsCount={
          partsData?.parts.length ?? 0
        }
        labourCount={
          combinedLabourEntries.filter(
            (entry) =>
              entry.entryStatus !== "running",
          ).length
        }
        submitBlocked={liveBlocked||!!jobData.runningLabour||checklistDirty}
        onChange={(form)=>{setCompletionForm(form);setDraftDirty(true);}}
        onStepChange={setCompletionStep}
        onClose={() => {
          if (
            !completionSaving &&
            !completionSubmitting
          ) {
            setCompletionOpen(false);
            setCompletionError("");
          }
        }}
        onSaveDraft={() =>
          void saveCompletion("save_draft")
        }
        onSubmit={() =>
          void saveCompletion("submit")
        }
      />
    </main>
  );
}

function Alert({
  kind,
  children,
}: {
  kind: "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <div
      role={kind==="error"?"alert":"status"}
      className={`mt-4 rounded-xl border p-4 text-sm font-semibold ${
        kind === "error"
          ? "border-red-200 bg-red-50 text-red-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      {children}
    </div>
  );
}

function formFromCompletion(
  completion: JobCompletion,
): CompletionForm {
  return {
    diagnosis: completion.diagnosis,
    workCarriedOut:
      completion.workCarriedOut,

    customerName: completion.customerName,
    customerPosition:
      completion.customerPosition,
    customerConfirmation:
      completion.customerConfirmation,

    signatureDataUrl:
      completion.signatureDataUrl,
    signatureStoragePath:
      completion.signatureStoragePath,

    machineTested:
      completion.machineTested,
    guardsFitted:
      completion.guardsFitted,
    areaLeftTidy:
      completion.areaLeftTidy,
    customerInstructed:
      completion.customerInstructed,
    photosChecked:
      completion.photosChecked,
    partsChecked:
      completion.partsChecked,
    labourChecked:
      completion.labourChecked,

    technicianNotes:
      completion.technicianNotes,
  };
}

function useElapsedTime(
  startTime: string | null,
) {
  const [now, setNow] = useState(() =>
    Date.now(),
  );

  useEffect(() => {
    if (!startTime) {
      return;
    }

    setNow(Date.now());

    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(interval);
    };
  }, [startTime]);

  if (!startTime) {
    return "00:00:00";
  }

  const started = new Date(
    startTime,
  ).getTime();

  if (!Number.isFinite(started)) {
    return "00:00:00";
  }

  const totalSeconds = Math.max(
    0,
    Math.floor((now - started) / 1000),
  );

  const hours = Math.floor(
    totalSeconds / 3600,
  );

  const minutes = Math.floor(
    (totalSeconds % 3600) / 60,
  );

  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) =>
      String(value).padStart(2, "0"),
    )
    .join(":");
}

async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
) {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) {
    throw new Error(error.message);
  }

  if (!session?.access_token) {
    throw new Error(
      "You must be signed in to continue.",
    );
  }

  const headers = new Headers(init.headers);

  headers.set(
    "Authorization",
    `Bearer ${session.access_token}`,
  );

  return offlineFetch(
    input,
    {
      ...init,
      headers,
    },
    async () => {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    },
  );
}

async function readJson(
  response: Response,
): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

function getApiError(
  result: unknown,
  fallback: string,
) {
  if (
    typeof result === "object" &&
    result !== null &&
    "error" in result &&
    typeof result.error === "string" &&
    result.error
  ) {
    return result.error;
  }

  return fallback;
}

function getApiMessage(
  result: unknown,
  fallback: string,
) {
  if (
    typeof result === "object" &&
    result !== null &&
    "message" in result &&
    typeof result.message === "string" &&
    result.message
  ) {
    return result.message;
  }

  return fallback;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "An unexpected error occurred.";
}

async function getCurrentLocation() {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return null;
  }

  return new Promise<{
    latitude: number;
    longitude: number;
    accuracy: number | null;
    capturedAt: string;
  } | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : null,
          capturedAt: new Date(position.timestamp).toISOString(),
        });
      },
      () => resolve(null),
      {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 60_000,
      },
    );
  });
}

function normalise(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}
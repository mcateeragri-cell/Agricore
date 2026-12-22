import { requireApiModule } from "@/lib/modules/api-access";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { reviewDecisionBlock, sameVersion, safePhotoPath, safeSignatureData, reviewStatus } from "@/lib/service/office-review";
import { NextRequest, NextResponse } from "next/server";

import {
  getOfficeAuth,
  normaliseStatus,
} from "../../_shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type DecisionAction = "approve" | "reject";

type DecisionBody = {
  action?: DecisionAction;
  officeNotes?: string;
  rejectionReason?: string;
  expectedCompletionVersion?: string; expectedJobVersion?: string;
  scope?: {companyId?:string;branchId?:string|null};
};

type CompletionRow = {
  id: string;
  company_id: string;
  job_id: string;
  assignment_id: string | null;

  submitted_by: string | null;
  technician_name: string | null;

  diagnosis: string | null;
  work_carried_out: string | null;

  customer_name: string | null;
  customer_position: string | null;
  customer_confirmation: boolean | null;

  signature_data_url: string | null;
  signature_storage_path: string | null;

  machine_tested: boolean | null;
  guards_fitted: boolean | null;
  area_left_tidy: boolean | null;
  customer_instructed: boolean | null;

  photos_checked: boolean | null;
  parts_checked: boolean | null;
  labour_checked: boolean | null;

  technician_notes: string | null;
  office_notes: string | null;
  rejection_reason: string | null;

  status: string;

  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;

  reviewed_by: string | null;

  created_at: string;
  updated_at: string;
};

type JobRow = {
  id: string;
  job_number: string;
  branch_id: string;
  updated_at: string;
  status: string;
  priority: string;
  fault_reported: string | null;
  diagnosis: string | null;
  work_carried_out: string | null;
  internal_notes: string | null;
  machine_hours: number | null;
  invoice_status: string;
  customer_id: string | null;
  machine_id: string | null;
};

type CustomerRow = {
  id: string;
  business_name: string|null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
};

type MachineRow = {
  id: string;
  make: string | null;
  model: string | null;
  registration: string | null;
  serial_number: string | null;
  machine_hours: number | null;
};

type LabourRow = {
  id: string;
  job_id: string;
  engineer_name: string | null;
  labour_date: string | null;
  start_time: string | null;
  finish_time: string | null;
  hours: number | null;
  hourly_rate: number | null;
  description: string | null;
  entry_status: string | null;
};

type PartRow = {
  id: string;
  job_id: string;
  part_number: string | null;
  description: string | null;
  quantity: number | null;
  unit_cost: number | null;
  unit_price: number | null;
  supplier: string | null;
  notes: string | null;
};

type PhotoRow = {
  id: string;
  job_id: string;
  file_path: string;
  caption: string | null;
  created_at: string;
};

export async function GET(
  _request: NextRequest,
  context: RouteContext,
) {
  const gate=await requireApiModule("jobs");if(gate)return gate;
  try {
    const { id } = await context.params;

    const auth = await getOfficeAuth();

    const authError = getAuthErrorResponse(auth);

    if (authError) {
      return authError;
    }

    if (!id) {
      return NextResponse.json(
        {
          error: "Completion ID is required.",
        },
        { status: 400 },
      );
    }

    const result = await loadCompletionDetail(
      auth.supabase,
      id,
      auth.companyId, auth.branchIds,
    );

    if (!result) {
      return NextResponse.json(
        {
          error: "Job completion was not found.",
        },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        reviewer: {
          id: auth.user!.id,
          fullName: auth.fullName,
          email: auth.user!.email ?? "",
          role: auth.role,
        },
        companyId:auth.companyId,branchId:auth.branchId,canDecide:auth.canDecide,canInvoice:auth.canInvoice&&auth.financeBranchIds.includes(result.job.branchId),
        ...result,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(
      "GET office completion detail error:",
      error,
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to load the job completion.",
      },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const gate=await requireApiModule("jobs");if(gate)return gate;
  try {
    const { id } = await context.params;

    const auth = await getOfficeAuth();

    const authError = getAuthErrorResponse(auth);

    if (authError) {
      return authError;
    }

    if(!auth.canDecide)return NextResponse.json({error:"You may view but not decide completion reviews."},{status:403});
    if (!id) {
      return NextResponse.json(
        {
          error: "Completion ID is required.",
        },
        { status: 400 },
      );
    }

    let body: DecisionBody;

    try {
      body = (await request.json()) as DecisionBody;
    } catch {
      return NextResponse.json(
        {
          error: "The request body is not valid JSON.",
        },
        { status: 400 },
      );
    }

    if(!body||typeof body!=="object"||body.scope?.companyId!==auth.companyId||body.scope?.branchId!==auth.branchId)
      return NextResponse.json({error:"The company or depot changed. Reopen this review."},{status:409});
    const action = body.action;
    const officeNotes = cleanText(body.officeNotes);
    const rejectionReason = cleanText(
      body.rejectionReason,
    );

    if(officeNotes.length>5000||rejectionReason.length>5000)return NextResponse.json({error:"Review notes must be 5,000 characters or fewer."},{status:400});
    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        {
          error:
            'Action must be either "approve" or "reject".',
        },
        { status: 400 },
      );
    }

    if (
      action === "reject" &&
      rejectionReason.length < 3
    ) {
      return NextResponse.json(
        {
          error:
            "A rejection reason is required when returning a job to the technician.",
        },
        { status: 400 },
      );
    }

    const {
      data: completionData,
      error: completionError,
    } = await auth.supabase
      .from("job_completions")
      .select("*")
      .eq("id", id)
      .eq("company_id", auth.companyId)
      .maybeSingle();

    if (completionError) {
      throw new Error(completionError.message);
    }

    if (!completionData) {
      return NextResponse.json(
        {
          error: "Job completion was not found.",
        },
        { status: 404 },
      );
    }

    const existingCompletion =
      completionData as CompletionRow;

    const job=await loadScopedJob(auth.supabase,existingCompletion.job_id,auth.companyId,auth.branchIds);
    if(!job)return NextResponse.json({error:"Completion not found in the selected depot."},{status:404});
    if(!sameVersion(existingCompletion.updated_at,body.expectedCompletionVersion)||!sameVersion(job.updated_at,body.expectedJobVersion))
      return NextResponse.json({error:"The submission or job changed. Refresh before deciding."},{status:409});
    const checks=await reviewChecks(auth.companyId,job,existingCompletion);
    if(checks.block)return NextResponse.json({error:checks.block},{status:409});
    if(action==="approve"&&!submissionEvidence(existingCompletion))return NextResponse.json({error:"Required completion evidence or checks are missing. Return the submission for correction."},{status:409});

    if(!(await decisionRowsComplete(auth.supabase,auth.companyId,job.id)))return NextResponse.json({error:"The evidence records are incomplete or unavailable. Refresh before reviewing."},{status:409});
    const now = new Date().toISOString();

    if (action === "approve") {
      const approvedCompletion =
        await approveCompletion({
          supabase: auth.supabase,
          completion: existingCompletion,
          reviewerId: auth.user!.id,
          job,
          officeNotes,
          reviewedAt: now,
          companyId: auth.companyId,
        });

      return NextResponse.json(
        {
          success: true,
          message:
            "Job completion approved and marked as ready for invoicing.",
          completion: mapCompletion(
            approvedCompletion,
          ),
        },
        {
          headers: {
            "Cache-Control": "no-store",
          },
        },
      );
    }

    const rejectedCompletion =
      await rejectCompletion({
        supabase: auth.supabase,
        completion: existingCompletion,
        reviewerId: auth.user!.id,
        job,
        officeNotes,
        rejectionReason,
        reviewedAt: now,
        companyId: auth.companyId,
      });

    return NextResponse.json(
      {
        success: true,
        message:
          "Job completion returned to the technician.",
        completion: mapCompletion(
          rejectedCompletion,
        ),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(
      "POST office completion decision error:",
      error,
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to save the review decision.",
      },
      { status: 500 },
    );
  }
}

async function loadCompletionDetail(
  supabase: Awaited<
    ReturnType<typeof getOfficeAuth>
  >["supabase"],
  completionId: string,
  companyId: string,
  branchIds:string[],
) {
  if(!branchIds.length)return null;
  const {
    data: completionData,
    error: completionError,
  } = await supabase
    .from("job_completions")
    .select("*")
    .eq("id", completionId)
    .eq("company_id", companyId)
    .maybeSingle();

  if (completionError) {
    throw new Error(completionError.message);
  }

  if (!completionData) {
    return null;
  }

  const completion =
    completionData as CompletionRow;

  const job=await loadScopedJob(supabase,completion.job_id,companyId,branchIds);
  if(!job||!reviewStatus(completion.status))return null;
  const checks=await reviewChecks(companyId,job,completion);

  const [
    customerResult,
    machineResult,
    labourResult,
    partsResult,
    photosResult,
  ] = await Promise.all([
    job.customer_id
      ? supabase
          .from("customers")
          .select(`
            id,
            business_name,
            contact_name,
            phone,
            email
          `)
          .eq("id", job.customer_id)
          .eq("company_id", companyId)
          .maybeSingle()
      : Promise.resolve({
          data: null,
          error: null,
        }),

    job.machine_id
      ? supabase
          .from("machines")
          .select(`
            id,
            make,
            model,
            registration,
            serial_number,
            machine_hours
          `)
          .eq("id", job.machine_id)
          .eq("company_id", companyId)
          .maybeSingle()
      : Promise.resolve({
          data: null,
          error: null,
        }),

    supabase
      .from("job_labour_entries")
      .select(`
        id,
        job_id,
        engineer_name,
        labour_date,
        start_time,
        finish_time,
        hours,
        hourly_rate,
        description,
        entry_status
      `,{count:"exact"})
      .eq("job_id", job.id)
      .eq("company_id", companyId)
      .order("labour_date", {
        ascending: true,
      })
      .order("start_time", {
        ascending: true,
      }),

    supabase
      .from("job_parts_used")
      .select(`
        id,
        job_id,
        part_number,
        description,
        quantity,
        unit_cost,
        unit_price,
        supplier,
        notes
      `,{count:"exact"})
      .eq("job_id", job.id)
      .eq("company_id", companyId)
      .order("created_at", {
        ascending: true,
      }),

    supabase
      .from("job_photos")
      .select(`
        id,
        job_id,
        file_path,
        caption,
        created_at
      `,{count:"exact"})
      .eq("job_id", job.id)
      .eq("company_id", companyId)
      .order("created_at", {
        ascending: true,
      }),
  ]);

  if (customerResult.error) {
    throw new Error(
      customerResult.error.message,
    );
  }

  if (machineResult.error) {
    throw new Error(machineResult.error.message);
  }

  if (labourResult.error) {
    throw new Error(labourResult.error.message);
  }

  if (partsResult.error) {
    throw new Error(partsResult.error.message);
  }

  if (photosResult.error) {
    throw new Error(photosResult.error.message);
  }

  const customer = customerResult.data
    ? (customerResult.data as CustomerRow)
    : null;

  const machine = machineResult.data
    ? (machineResult.data as MachineRow)
    : null;

  const labourRows =
    (labourResult.data ?? []) as LabourRow[];

  const partRows =
    (partsResult.data ?? []) as PartRow[];

  const photoRows =
    (photosResult.data ?? []) as PhotoRow[];

  const labourEntries = labourRows.map(
    (entry) => {
      const hours = safeNumber(entry.hours);
      const hourlyRate = safeNumber(
        entry.hourly_rate,
      );

      return {
        id: entry.id,
        engineerName:
          entry.engineer_name ?? "",
        labourDate: entry.labour_date ?? "",
        startTime: entry.start_time ?? "",
        finishTime: entry.finish_time ?? "",
        hours:
          entry.hours === null
            ? null
            : hours,
        hourlyRate,
        description:
          entry.description ?? "",
        entryStatus:
          entry.entry_status ?? "",
      };
    },
  );

  const parts = partRows.map((part) => {
    const quantity = safeNumber(
      part.quantity,
    );
    const unitCost = safeNumber(
      part.unit_cost,
    );
    const unitPrice = safeNumber(
      part.unit_price,
    );

    return {
      id: part.id,
      partNumber: part.part_number ?? "",
      description: part.description ?? "",
      quantity,
      unitCost,
      unitPrice,
      supplier: part.supplier ?? "",
      notes: part.notes ?? "",
      lineCost: roundMoney(
        quantity * unitCost,
      ),
      lineTotal: roundMoney(
        quantity * unitPrice,
      ),
    };
  });

  const photos = await Promise.all(photoRows.map(async(photo) => ({
    id: photo.id,
    filePath: photo.file_path,
    caption: photo.caption ?? "",
    createdAt: photo.created_at,
    url: await getPhotoUrl(companyId,job.id,photo.file_path),
  })));

  const completeRows=labourResult.count===labourRows.length&&partsResult.count===partRows.length&&photosResult.count===photoRows.length&&await decisionRowsComplete(supabase,companyId,job.id);
  const totals = {
    labourHours: roundNumber(
      labourEntries.filter(entry=>normaliseStatus(entry.entryStatus)!=="running").reduce(
        (total, entry) =>
          total + safeNumber(entry.hours),
        0,
      ),
    ),

    labourValue: roundMoney(
      labourEntries.filter(entry=>normaliseStatus(entry.entryStatus)!=="running").reduce(
        (total, entry) =>
          total +
          safeNumber(entry.hours) *
            safeNumber(entry.hourlyRate),
        0,
      ),
    ),

    partsCost: roundMoney(
      parts.reduce(
        (total, part) =>
          total + part.lineCost,
        0,
      ),
    ),

    partsValue: roundMoney(
      parts.reduce(
        (total, part) =>
          total + part.lineTotal,
        0,
      ),
    ),
  };

  return {
    decisionBlock:checks.block||(!completeRows?"Evidence records are incomplete. Review the full job before making a decision.":""),
    evidenceComplete:submissionEvidence(completion)&&completeRows,
    linkedInvoiceExists:checks.hasInvoice,jobVersion:job.updated_at,
    job: {
      id: job.id, branchId:job.branch_id,
      jobNumber: job.job_number,
      status: job.status,
      priority: job.priority,
      faultReported:
        job.fault_reported ?? "",
      diagnosis: job.diagnosis ?? "",
      workCarriedOut:
        job.work_carried_out ?? "",
      internalNotes:
        job.internal_notes ?? "",
      machineHours:
        job.machine_hours ?? null,
      invoiceStatus:
        job.invoice_status ?? "",
    },

    customer: customer
      ? {
          id: customer.id,
          name: customer.business_name||customer.contact_name||"Unnamed customer",
          contactName:
            customer.contact_name ?? "",
          phone: customer.phone ?? "",
          email: customer.email ?? "",
        }
      : null,

    machine: machine
      ? {
          id: machine.id,
          displayName:
            buildMachineName(machine),
          registration:
            machine.registration ?? "",
          serialNumber:
            machine.serial_number ?? "",
          machineHours:
            machine.machine_hours ?? null,
        }
      : null,

    completion: mapCompletion(completion),

    labourEntries,
    parts,
    photos,
    totals,
  };
}

type OfficeClient=Awaited<ReturnType<typeof getOfficeAuth>>["supabase"];
async function loadScopedJob(supabase:OfficeClient,jobId:string,companyId:string,branchIds:string[]):Promise<JobRow|null>{
  if(!branchIds.length)return null;
  const {data,error}=await supabase.from("jobs").select("id,job_number,branch_id,updated_at,status,priority,fault_reported,diagnosis,work_carried_out,internal_notes,machine_hours,invoice_status,customer_id,machine_id").eq("id",jobId).eq("company_id",companyId).in("branch_id",branchIds).maybeSingle();
  if(error)throw new Error(error.message);return data as JobRow|null;
}
// Scoped job access was verified with the signed-in client; narrowly check existence of invoice and running labour, not other records.
async function reviewChecks(companyId:string,job:JobRow,completion:CompletionRow){
  const admin=createSupabaseAdmin();
  const [invoices,running]=await Promise.all([
    admin.from("invoices").select("id").eq("company_id",companyId).eq("job_id",job.id).or("status.is.null,status.neq.void").limit(1),
    admin.from("job_labour_entries").select("id").eq("company_id",companyId).eq("job_id",job.id).eq("entry_status","running").limit(1)
  ]);
  if(invoices.error||running.error)throw new Error("Unable to verify invoice or labour status.");
  const hasInvoice=!!invoices.data?.length;
  return {hasInvoice,block:reviewDecisionBlock({completion:completion.status,job:job.status,invoice:job.invoice_status,hasInvoice,runningLabour:!!running.data?.length})};
}
function submissionEvidence(c:CompletionRow){
  return !!(c.diagnosis?.trim()&&c.work_carried_out?.trim()&&c.customer_name?.trim()&&c.customer_confirmation&&(safeSignatureData(c.signature_data_url)||c.signature_storage_path?.trim())&&c.machine_tested&&c.guards_fitted&&c.area_left_tidy&&c.photos_checked&&c.parts_checked&&c.labour_checked);
}
// Verify that the signed-in view covers all records for the already authorised job.
async function decisionRowsComplete(supabase:OfficeClient,companyId:string,jobId:string){
  const admin=createSupabaseAdmin();
  const results=await Promise.all(["job_labour_entries","job_parts_used","job_photos"].map(async(table)=>{
    const [visible,actual]=await Promise.all([supabase,admin].map(client=>client.from(table).select("id",{count:"exact",head:true}).eq("company_id",companyId).eq("job_id",jobId)));
    return !visible.error&&!actual.error&&typeof actual.count==="number"&&visible.count===actual.count&&actual.count<=1000;
  }));
  return results.every(Boolean);
}
type DecisionInput={supabase:OfficeClient;completion:CompletionRow;job:JobRow;reviewerId:string;officeNotes:string;reviewedAt:string;companyId:string};
async function approveCompletion(input:DecisionInput){return commitDecision(input,"approved","");}
async function rejectCompletion(input:DecisionInput&{rejectionReason:string}){return commitDecision(input,"rejected",input.rejectionReason);}
async function commitDecision({supabase,completion,job,reviewerId,officeNotes,reviewedAt,companyId}:DecisionInput,status:"approved"|"rejected",rejectionReason:string){
  const approval=status==="approved";
  const update={status,office_notes:officeNotes,rejection_reason:rejectionReason,reviewed_by:reviewerId,reviewed_at:reviewedAt,approved_at:approval?reviewedAt:null,rejected_at:approval?null:reviewedAt,updated_at:reviewedAt};
  const {data:reviewed,error}=await supabase.from("job_completions").update(update).eq("company_id",companyId).eq("id",completion.id).eq("job_id",job.id).eq("status","submitted").eq("updated_at",completion.updated_at).select("*").maybeSingle();
  if(error||!reviewed)throw new Error("The completion could not be saved or has changed. Refresh before retrying.");
  const jobUpdate=approval?{invoice_status:"ready",status:"completed",diagnosis:completion.diagnosis??"",work_carried_out:completion.work_carried_out??"",updated_at:reviewedAt}:{invoice_status:"not_ready",status:"in_progress",updated_at:reviewedAt};
  let query=supabase.from("jobs").update(jobUpdate).eq("id",job.id).eq("company_id",companyId).eq("branch_id",job.branch_id).eq("status",job.status).eq("updated_at",job.updated_at);
  query=job.invoice_status===null?query.is("invoice_status",null):query.eq("invoice_status",job.invoice_status);
  const result=await query.select("id").maybeSingle();
  if(result.error)throw new Error("Review saved but job update could not be verified. Refresh and reconcile the job and review before taking another action.");
  if(!result.data){
    // Confirmed zero updated job rows. Revert only the precise review version, never a subsequent decision.
    const rollback=await supabase.from("job_completions").update({status:completion.status,office_notes:completion.office_notes,rejection_reason:completion.rejection_reason,reviewed_by:completion.reviewed_by,reviewed_at:completion.reviewed_at,approved_at:completion.approved_at,rejected_at:completion.rejected_at}).eq("id",completion.id).eq("company_id",companyId).eq("status",status).eq("updated_at",reviewed.updated_at).select("id").maybeSingle();
    throw new Error(rollback.error||!rollback.data?"The job changed and the review could not be reverted. Reconcile both records before continuing.":"The job changed before the review could finish. The review was reverted; refresh.");
  }
  return reviewed as CompletionRow;
}

function getAuthErrorResponse(
  auth: Awaited<
    ReturnType<typeof getOfficeAuth>
  >,
) {
  if (!auth.user) {
    return NextResponse.json(
      {
        error:
          auth.error ??
          "You must be signed in.",
      },
      { status: 401 },
    );
  }

  if (!auth.canReview) {
    return NextResponse.json(
      {
        error:
          "You do not have permission to review job completions.",
      },
      { status: 403 },
    );
  }

  return null;
}

function mapCompletion(
  completion: CompletionRow,
) {
  return {
    id: completion.id,
    companyId: completion.company_id,
    jobId: completion.job_id,
    assignmentId:
      completion.assignment_id,

    submittedBy:
      completion.submitted_by ?? "",
    technicianName:
      completion.technician_name ?? "",

    diagnosis:
      completion.diagnosis ?? "",
    workCarriedOut:
      completion.work_carried_out ?? "",

    customerName:
      completion.customer_name ?? "",
    customerPosition:
      completion.customer_position ?? "",
    customerConfirmation: Boolean(
      completion.customer_confirmation,
    ),

    signatureDataUrl:
      safeSignatureData(completion.signature_data_url)||null,
    signatureStoragePath:
      completion.signature_storage_path,

    machineTested: Boolean(
      completion.machine_tested,
    ),
    guardsFitted: Boolean(
      completion.guards_fitted,
    ),
    areaLeftTidy: Boolean(
      completion.area_left_tidy,
    ),
    customerInstructed: Boolean(
      completion.customer_instructed,
    ),

    photosChecked: Boolean(
      completion.photos_checked,
    ),
    partsChecked: Boolean(
      completion.parts_checked,
    ),
    labourChecked: Boolean(
      completion.labour_checked,
    ),

    technicianNotes:
      completion.technician_notes ?? "",
    officeNotes:
      completion.office_notes ?? "",
    rejectionReason:
      completion.rejection_reason ?? "",

    status: normaliseStatus(
      completion.status,
    ),

    submittedAt:
      completion.submitted_at,
    reviewedAt:
      completion.reviewed_at,
    approvedAt:
      completion.approved_at,
    rejectedAt:
      completion.rejected_at,

    createdAt: completion.created_at,
    updatedAt: completion.updated_at,
  };
}

async function getPhotoUrl(companyId:string,jobId:string,filePath:string){
  if(!safePhotoPath(filePath,companyId,jobId))return "";
  const {data,error}=await createSupabaseAdmin().storage.from("job-photos").createSignedUrl(filePath,300);
  return error?"":data?.signedUrl??"";
}

function buildMachineName(
  machine: MachineRow,
) {
  const name = [
    machine.make,
    machine.model,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return name || "Machine";
}

function cleanText(
  value: unknown,
) {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function safeNumber(
  value: unknown,
) {
  if (
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);

    return Number.isFinite(parsed)
      ? parsed
      : 0;
  }

  return 0;
}

function roundNumber(
  value: number,
) {
  return Math.round(value * 100) / 100;
}

function roundMoney(
  value: number,
) {
  return Math.round(value * 100) / 100;
}
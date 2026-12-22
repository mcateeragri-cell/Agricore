import { completeVisibleRows, persistedLinesMatch, validNumber, prepareLine, preparedTotals, preparationFingerprint, readDraftOptions, type PreparedLine } from "@/lib/service/invoice-preparation";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { invoiceReviewBlock,isInvoiceStatusEditable,normaliseOfficeStatus } from "@/lib/service/office-review";
import { requireApiModule } from "@/lib/modules/api-access";
import { NextRequest, NextResponse } from "next/server";

import {
  getOfficeAuth,
  normaliseStatus,
} from "../../../_shared";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    jobId: string;
  }>;
};

type CreateInvoiceBody = {
  scope?: {companyId:string;branchId:string|null;financeBranchId:string|null};
  mode?: "preview"|"create";
  expectedFingerprint?: string;
  confirmed?: boolean;
  vatRate?: number;
  dueInDays?: number;
  includeZeroValueWorkDescription?: boolean;
  travelCharge?:number;
  calloutCharge?:number;
};

type JobRow = {
  id: string;
  job_number: string;
  branch_id:string;
  updated_at:string;
  status: string;
  invoice_status: string | null;
  customer_id: string | null;
  machine_id: string | null;
  fault_reported: string | null;
  diagnosis: string | null;
  work_carried_out: string | null;
  machine_hours: number | null;
};

type CustomerRow = {
  id: string;
  business_name: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  postcode: string | null;
};

type MachineRow = {
  id: string;
  make: string | null;
  model: string | null;
  registration: string | null;
  serial_number: string | null;
};

type CompletionRow = {
  id: string;
  job_id: string;
  status: string;
  diagnosis: string | null;
  work_carried_out: string | null;
  technician_name: string | null;
  customer_name: string | null;
  approved_at: string | null;
};

type LabourRow = {
  id: string;
  engineer_name: string | null;
  labour_date: string | null;
  start_time: string | null;
  finish_time: string | null;
  hours: number | string | null;
  hourly_rate: number | string | null;
  description: string | null;
  entry_status: string | null;
};

type PartRow = {
  id: string;
  part_number: string | null;
  description: string | null;
  quantity: number | string | null;
  unit_price: number | string | null;
  notes: string | null;
};

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const moduleGate = await requireApiModule("invoices");
  if (moduleGate) return moduleGate;
  const jobsGate=await requireApiModule("jobs");if(jobsGate)return jobsGate;

  try {
    const { jobId } = await context.params;
    const auth = await getOfficeAuth();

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

    if (!auth.canInvoice) {
      return NextResponse.json(
        {
          error:
            "You do not have permission to create invoices.",
        },
        { status: 403 },
      );
    }

    if (!jobId) {
      return NextResponse.json(
        {
          error: "Job ID is required.",
        },
        { status: 400 },
      );
    }

    let body: CreateInvoiceBody = {};

    try {
      const rawBody = await request.text();

      if (rawBody.trim()) {
        body = JSON.parse(
          rawBody,
        ) as CreateInvoiceBody;
      }
    } catch {
      return NextResponse.json(
        {
          error:
            "The request body is not valid JSON.",
        },
        { status: 400 },
      );
    }

    if(!body||typeof body!=="object"||body.scope?.companyId!==auth.companyId||body.scope?.branchId!==auth.branchId||body.scope?.financeBranchId!==auth.financeBranchId)
      return NextResponse.json({error:"The workspace changed. Reopen the job before preparing an invoice."},{status:409});
    if(body.mode!=="preview"&&body.mode!=="create")return NextResponse.json({error:"Prepare and review the invoice before creating a draft."},{status:400});
    if(body.mode==="create"&&(body.confirmed!==true||typeof body.expectedFingerprint!=="string"||! /^[a-f0-9]{64}$/.test(body.expectedFingerprint)))return NextResponse.json({error:"An explicit confirmation of a current invoice preview is required."},{status:409});
    if(!auth.branchIds.length||!auth.financeBranchIds.length)return NextResponse.json({error:"No operational and finance depot access for invoicing."},{status:403});

    const {
      data: jobData,
      error: jobError,
    } = await auth.supabase
      .from("jobs")
      .select(`
        id,
        job_number,
        branch_id,updated_at,
        status,
        invoice_status,
        customer_id,
        machine_id,
        fault_reported,
        diagnosis,
        work_carried_out,
        machine_hours
      `)
      .eq("id", jobId)
      .eq("company_id", auth.companyId)
      .in("branch_id",auth.branchIds)
      .maybeSingle();

    if (jobError) {
      throw new Error(jobError.message);
    }

    if (!jobData) {
      return NextResponse.json(
        {
          error: "Job was not found.",
        },
        { status: 404 },
      );
    }

    const job = jobData as JobRow;

    if (
      normaliseStatus(job.status) !==
      "completed"
    ) {
      return NextResponse.json(
        {
          error:
            "Only completed jobs can be invoiced.",
        },
        { status: 409 },
      );
    }

    if(!auth.financeBranchIds.includes(job.branch_id))return NextResponse.json({error:"The job's depot is outside your active finance scope."},{status:403});
    const admin=createSupabaseAdmin();
    // Narrow existence check after the signed-in scoped job lookup. Visibility of another linked invoice cannot allow a duplicate.
    const existingCheck=await admin.from("invoices").select("id").eq("job_id",jobId).eq("company_id",auth.companyId).or("status.is.null,status.neq.void").limit(2);
    if(existingCheck.error)throw new Error("Unable to verify existing invoices.");
    if(existingCheck.data?.length){
      const existing=await auth.supabase.from("invoices").select("id,invoice_number,status,total").eq("id",existingCheck.data[0].id).eq("company_id",auth.companyId).in("branch_id",auth.financeBranchIds).maybeSingle();
      return NextResponse.json({error:"An invoice already exists for this job.",...(existing.error||!existing.data?{}:{invoice:existing.data})},{status:409});
    }
    if(!isInvoiceStatusEditable(job.invoice_status))return NextResponse.json({error:"This job already has a progressed invoice status. Reconcile it before creating a draft."},{status:409});

    const [
      customerResult,
      machineResult,
      completionResult,
      labourResult,
      partsResult,settingsResult,actualLabour,actualParts,travelCount,activeTravel,
    ] = await Promise.all([
      job.customer_id
        ? auth.supabase
            .from("customers")
            .select(`
              id,
              business_name,
              contact_name,
              phone,
              email,
              address,
              postcode
            `)
            .eq("id", job.customer_id)
            .eq("company_id", auth.companyId)
            .maybeSingle()
        : Promise.resolve({
            data: null,
            error: null,
          }),

      job.machine_id
        ? auth.supabase
            .from("machines")
            .select(
              "id, make, model, registration, serial_number",
            )
            .eq("id", job.machine_id)
            .eq("company_id", auth.companyId)
            .maybeSingle()
        : Promise.resolve({
            data: null,
            error: null,
          }),

      admin
        .from("job_completions")
        .select(`
          id,
          job_id,
          status,
          diagnosis,
          work_carried_out,
          technician_name,
          customer_name,
          approved_at,
          updated_at
        `)
        .eq("job_id", jobId)
        .eq("company_id", auth.companyId)

        .maybeSingle(),

      auth.supabase
        .from("job_labour_entries")
        .select(`
          id,
          engineer_name,
          labour_date,
          start_time,
          finish_time,
          hours,
          hourly_rate,
          description,
          entry_status
        `,{count:"exact"})
        .eq("job_id", jobId)
        .eq("company_id", auth.companyId)
        .order("labour_date", {
          ascending: true,
        })
        .order("start_time", {
          ascending: true,
        }).order("id"),

      auth.supabase
        .from("job_parts_used")
        .select(`
          id,
          part_number,
          description,
          quantity,
          unit_price,
          notes
        `,{count:"exact"})
        .eq("job_id", jobId)
        .eq("company_id", auth.companyId)
        .order("created_at", {
          ascending: true,
        }).order("id"),
      admin.from("company_settings").select("default_tax_rate,payment_terms_days,currency_code,tax_name").eq("company_id",auth.companyId).maybeSingle(),
      admin.from("job_labour_entries").select("id",{count:"exact",head:true}).eq("company_id",auth.companyId).eq("job_id",jobId),
      admin.from("job_parts_used").select("id",{count:"exact",head:true}).eq("company_id",auth.companyId).eq("job_id",jobId),
      admin.from("job_travel_sessions").select("id",{count:"exact",head:true}).eq("company_id",auth.companyId).eq("job_id",jobId),
      admin.from("job_travel_sessions").select("id").eq("company_id",auth.companyId).eq("job_id",jobId).eq("status","in_progress").limit(1),
    ]);

    if (customerResult.error) {
      throw new Error(
        customerResult.error.message,
      );
    }

    if (machineResult.error) {
      throw new Error(
        machineResult.error.message,
      );
    }

    if (completionResult.error) {
      throw new Error(
        completionResult.error.message,
      );
    }

    if (labourResult.error) {
      throw new Error(
        labourResult.error.message,
      );
    }

    if (partsResult.error) {
      throw new Error(
        partsResult.error.message,
      );
    }

    if(settingsResult.error||actualLabour.error||actualParts.error||travelCount.error||activeTravel.error||travelCount.count===null)throw new Error("Unable to verify company billing defaults or complete job records.");
    if(activeTravel.data?.length)return NextResponse.json({error:"An active travel session remains on this job. Finish or reconcile travel before preparing an invoice."},{status:409});
    const defaults={vatRate:settingsResult.data?.default_tax_rate??20,dueInDays:settingsResult.data?.payment_terms_days??7};
    const options=readDraftOptions(body,defaults);
    if(!options)return NextResponse.json({error:"Enter valid tax, payment terms and non-negative additional charges."},{status:400});
    const taxName=cleanText(settingsResult.data?.tax_name)||"VAT";
    const currencyCode=cleanText(settingsResult.data?.currency_code)||"GBP";
    const defaultsFallback=settingsResult.data?.default_tax_rate==null||settingsResult.data?.payment_terms_days==null;
    const customer = customerResult.data
      ? (customerResult.data as CustomerRow)
      : null;

    const machine =
      machineResult.data as MachineRow | null;

    // Rapid job creation deliberately allows a minimal customer record so the
    // service desk can get urgent work assigned immediately. Before invoicing,
    // require the billing identity/address to be completed.
    if (!customer) {
      return NextResponse.json(
        { error: "Complete the customer record before creating an invoice." },
        { status: 409 },
      );
    }

    const missingBillingFields: string[] = [];
    if (!cleanText(customer.business_name) && !cleanText(customer.contact_name)) {
      missingBillingFields.push("customer name");
    }
    if (!cleanText(customer.address)) {
      missingBillingFields.push("billing address");
    }
    if (!cleanText(customer.postcode)) {
      missingBillingFields.push("postcode");
    }

    if (missingBillingFields.length > 0) {
      return NextResponse.json(
        {
          error: `Customer details are incomplete. Add ${missingBillingFields.join(", ")} before creating the invoice.`,
          code: "customer_billing_details_incomplete",
          customerId: customer.id,
          missingFields: missingBillingFields,
        },
        { status: 409 },
      );
    }

    const completion = completionResult.data
      ? (completionResult.data as CompletionRow)
      : null;

    const reviewBlock=invoiceReviewBlock(completion?completion.status:null);
    if(reviewBlock)return NextResponse.json({error:reviewBlock},{status:409});
    if(completion&&normaliseOfficeStatus(job.invoice_status)!=="ready")return NextResponse.json({error:"The approved submission and job are not both invoice-ready. Reconcile the review."},{status:409});
    // Manually completed office jobs without a submission retain their manual invoicing path.
    if(!completeVisibleRows(labourResult.count,(labourResult.data??[]).length,actualLabour.count)||!completeVisibleRows(partsResult.count,(partsResult.data??[]).length,actualParts.count))
      return NextResponse.json({error:"Labour or parts records are incomplete. Review the entire job before invoicing."},{status:409});
    const running=await admin.from("job_labour_entries").select("id").eq("company_id",auth.companyId).eq("job_id",jobId).eq("entry_status","running").limit(1);
    if(running.error)throw new Error("Unable to verify labour timers.");
    if(running.data?.length)return NextResponse.json({error:"Stop all running labour timers before invoicing."},{status:409});

    const labourEntries =
      (labourResult.data ??
        []) as LabourRow[];

    const parts =
      (partsResult.data ?? []) as PartRow[];

    const invoiceItems:PreparedLine[]=[];
    const workDescription=cleanText(completion?.work_carried_out)||cleanText(job.work_carried_out);
    const diagnosis=cleanText(completion?.diagnosis)||cleanText(job.diagnosis);
    const addLine=(type:PreparedLine["item_type"],id:string|null,description:string,qty:unknown,rate:unknown)=>{
      const line=prepareLine(type,id,description,qty,rate,invoiceItems.length);
      if(!line)return false;
      invoiceItems.push(line);return true;
    };
    if(options.includeZeroValueWorkDescription&&workDescription)addLine("other",completion?.id??null,"Work carried out: "+workDescription,1,0);
    for(const labour of labourEntries){
      if(normaliseStatus(labour.entry_status)!=="completed")return NextResponse.json({error:"A labour record is not marked completed. Review labour on the job card."},{status:409});
      const description=[cleanText(labour.description)||"Engineering labour",cleanText(labour.engineer_name)?`Engineer: ${cleanText(labour.engineer_name)}`:"",labour.labour_date?`Date: ${formatDate(labour.labour_date)}`:""].filter(Boolean).join(" — ");
      if(!addLine("labour",labour.id,description,labour.hours,labour.hourly_rate))return NextResponse.json({error:"A labour record has missing or invalid hours/rate. Correct it on the job card before invoicing."},{status:409});
    }
    for(const part of parts){
      const description=[cleanText(part.part_number),cleanText(part.description)||"Part supplied"].filter(Boolean).join(" — ");
      if(!addLine("part",part.id,description,part.quantity,part.unit_price))return NextResponse.json({error:"A part has missing or invalid quantity/price. Correct it on the job card before invoicing."},{status:409});
    }
    if(options.travelCharge>0&&!addLine("travel",null,"Travel charge (office-entered)",1,options.travelCharge))return NextResponse.json({error:"Invalid travel charge."},{status:400});
    if(options.calloutCharge>0&&!addLine("callout",null,"Call-out charge (office-entered)",1,options.calloutCharge))return NextResponse.json({error:"Invalid call-out charge."},{status:400});
    const totals=preparedTotals(invoiceItems,options.vatRate);
    if(!totals)return NextResponse.json({error:"Add billable labour, parts or an explicitly agreed charge. Check that totals are within supported limits."},{status:409});
    const {subtotal,vatAmount,total}=totals;
    const canCreate=subtotal>0;
    const {vatRate,dueInDays}=options;
    const issueDate=new Date();
    const dueDate=new Date(issueDate);
    dueDate.setUTCDate(dueDate.getUTCDate()+dueInDays);
    const machineName =
      buildMachineName(machine);

    const notes = buildInvoiceNotes({
      job,
      machine,
      diagnosis,
      workDescription,
      technicianName:
        completion?.technician_name ?? "",
    });

    const customerDisplayName=cleanText(customer.business_name)||cleanText(customer.contact_name);
    const paymentTerms=`Payment due within ${dueInDays} days`;
    const billingAddress=[customer.address,customer.postcode].filter(Boolean).join("\n");
    const preview={
      jobId:job.id,jobNumber:job.job_number,customerId:customer.id,customerName:customerDisplayName,
      customerEmail:customer.email??"",billingAddress,machineName,notes,options,totals,items:invoiceItems,
      issueDate:dateOnly(issueDate),dueDate:dateOnly(dueDate),paymentTerms,
      currencyCode,taxName,defaultsFallback,travelSessions:travelCount.count,
      completionStatus:completion?.status??null,canCreate,
      scope:{companyId:auth.companyId,branchId:auth.branchId,financeBranchId:auth.financeBranchId},
    };
    const fingerprint=preparationFingerprint({preview,defaults:settingsResult.data,job,completion:completionResult.data,customer,machine,labourEntries,parts,userId:auth.user.id});
    if(body.mode==="preview")return NextResponse.json({preview:{...preview,fingerprint}},{headers:{"Cache-Control":"no-store"}});
    if(!canCreate)return NextResponse.json({error:"Add billable labour, parts or an agreed additional charge before creating a draft."},{status:409});
    if(body.expectedFingerprint!==fingerprint)return NextResponse.json({error:"The job, billing settings, entries or preview options changed. Prepare the invoice again before saving.",code:"preview_changed"},{status:409});

    // Refresh the source versions before any new draft is written.
    const [latestJob,latestCompletion,latestInvoice]=await Promise.all([
      auth.supabase.from("jobs").select("id").eq("id",job.id).eq("company_id",auth.companyId).eq("branch_id",job.branch_id).eq("updated_at",job.updated_at).maybeSingle(),
      admin.from("job_completions").select("id,status,updated_at").eq("company_id",auth.companyId).eq("job_id",job.id).maybeSingle(),
      admin.from("invoices").select("id").eq("company_id",auth.companyId).eq("job_id",job.id).or("status.is.null,status.neq.void").limit(1),
    ]);
    if(latestJob.error||latestCompletion.error||latestInvoice.error)throw new Error("Unable to reverify invoice source records.");
    if(!latestJob.data||latestInvoice.data?.length||latestCompletion.data?.id!==completionResult.data?.id||latestCompletion.data?.status!==completionResult.data?.status||latestCompletion.data?.updated_at!==completionResult.data?.updated_at)
      return NextResponse.json({error:"The invoice source or review changed. Refresh before preparing a new draft."},{status:409});
    const {
      data: invoiceNumber,
      error: invoiceNumberError,
    } = await auth.supabase.rpc(
      "next_invoice_number",
    );

    if (
      invoiceNumberError ||
      typeof invoiceNumber !== "string" ||
      !invoiceNumber.trim()
    ) {
      throw new Error(
        invoiceNumberError?.message ??
          "Unable to generate an invoice number.",
      );
    }

    const {
      data: invoice,
      error: invoiceError,
    } = await auth.supabase
      .from("invoices")
      .insert({
        company_id: auth.companyId,
        branch_id:job.branch_id,
        invoice_number:
          invoiceNumber.trim(),
        job_id: job.id,
        customer_id: customer?.id ?? null,

        status: "draft",

        issue_date: dateOnly(issueDate),
        due_date: dateOnly(dueDate),

        subtotal,
        vat_rate: vatRate,
        vat_amount: vatAmount,
        total,
        amount_paid: 0,

        customer_name:
          customerDisplayName,

        customer_email:
          customer?.email ?? "",

        customer_phone:
          customer?.phone ?? "",

        billing_address: billingAddress,

        notes,

        payment_terms:paymentTerms,

        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (invoiceError || !invoice) {
      throw new Error(
        invoiceError?.message ??
          "Unable to create the invoice.",
      );
    }

    const itemRows = invoiceItems.map(
      (item) => ({
        ...item,
        company_id: auth.companyId,
        invoice_id: invoice.id,
      }),
    );

    const {
      data: insertedItems,
      error: itemError,
    } = await auth.supabase
      .from("invoice_items")
      .insert(itemRows)
      .select("*");

    const headerMatches=invoice.company_id===auth.companyId&&invoice.branch_id===job.branch_id&&invoice.job_id===job.id&&invoice.customer_id===customer.id&&invoice.status==="draft"&&validNumber(invoice.subtotal,9_999_999.99)===subtotal&&validNumber(invoice.vat_rate,100)===vatRate&&validNumber(invoice.vat_amount,9_999_999.99)===vatAmount&&validNumber(invoice.total,9_999_999.99)===total;
    if(itemError||!headerMatches||!persistedLinesMatch(invoiceItems,insertedItems)){
      // Do not delete on an uncertain insert response: it may have committed.
      console.error("Draft invoice lines need reconciliation:",invoice.id,itemError);
      return NextResponse.json({error:"A draft header was created, but its saved values or lines could not be verified. Open and reconcile the existing draft before sending or retrying.",code:"draft_needs_reconciliation",invoice:{id:invoice.id}},{status:409});
    }

    let jobUpdate=auth.supabase.from("jobs").update({invoice_status:"draft",updated_at:new Date().toISOString()}).eq("id",job.id).eq("company_id",auth.companyId).eq("branch_id",job.branch_id).eq("updated_at",job.updated_at).eq("status",job.status);
    jobUpdate=job.invoice_status===null?jobUpdate.is("invoice_status",null):jobUpdate.eq("invoice_status",job.invoice_status);
    const jobUpdateResult=await jobUpdate.select("id").maybeSingle();
    if(jobUpdateResult.error||!jobUpdateResult.data)console.error("Draft invoice created, but job status needs reconciliation:",jobUpdateResult.error);

    return NextResponse.json(
      {
        success: true,
        reconciliationRequired:!!(jobUpdateResult.error||!jobUpdateResult.data),

        message:
          jobUpdateResult.error||!jobUpdateResult.data?"Draft invoice created; the job invoice status needs reconciliation.":"Draft invoice created from the completed job.",

        invoice: {
          ...invoice,
          machineName,
          items: insertedItems ?? [],
        },
      },
      {
        status: 201,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error(
      "POST create invoice from job error:",
      error,
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to create the invoice.",
      },
      { status: 500 },
    );
  }
}

function buildInvoiceNotes({
  job,
  machine,
  diagnosis,
  workDescription,
  technicianName,
}: {
  job: JobRow;
  machine: MachineRow | null;
  diagnosis: string;
  workDescription: string;
  technicianName: string;
}) {
  const sections = [
    `Job number: ${job.job_number}`,

    machine
      ? `Machine: ${buildMachineName(
          machine,
        )}`
      : "",

    machine?.registration
      ? `Registration: ${machine.registration}`
      : "",

    machine?.serial_number
      ? `Serial number: ${machine.serial_number}`
      : "",

    job.machine_hours !== null
      ? `Machine hours: ${job.machine_hours}`
      : "",

    technicianName
      ? `Engineer: ${technicianName}`
      : "",

    job.fault_reported
      ? `Fault reported: ${cleanText(
          job.fault_reported,
        )}`
      : "",

    diagnosis
      ? `Diagnosis: ${diagnosis}`
      : "",

    workDescription
      ? `Work carried out: ${workDescription}`
      : "",
  ].filter(Boolean);

  return sections.join("\n");
}

function buildMachineName(
  machine: MachineRow | null,
) {
  if (!machine) {
    return "";
  }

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

function dateOnly(
  value: Date,
) {
  return value
    .toISOString()
    .slice(0, 10);
}

function formatDate(
  value: string,
) {
  const date = new Date(
    `${value}T00:00:00`,
  );

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(
    "en-GB",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    },
  ).format(date);
}
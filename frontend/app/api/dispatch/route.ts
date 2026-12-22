import { requireApiModule } from "@/lib/modules/api-access";
import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  getAuthenticatedUserContext,
} from "@/lib/auth/require-permission";
import {
  createSupabaseServerClient,
} from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/payments/supabase-admin";
import { bookingStates, canReceiveJob, isOpenDispatchJob, isPlannedBooking, sameBookingVersion, validBookingWindow, validDateKey, validDispatchDayRange, type BookingVersion } from "@/lib/service/dispatch";
import { loadFieldOperationsSettings } from "@/lib/field-operations-settings";
function canManageDispatch(
  permissions: string[],
) {
  return (
    permissions.includes("jobs.assign") ||
    permissions.includes("jobs.edit") ||
    permissions.includes("calendar.manage")
  );
}

export async function GET(
  request: NextRequest,
) {
  const moduleGate = await requireApiModule("dispatch");
  if (moduleGate) return moduleGate;

  try {
    const auth =
      await getAuthenticatedUserContext();

    if (!auth) {
      return NextResponse.json(
        {
          error: "Unauthorised",
        },
        {
          status: 401,
        },
      );
    }

    if (
      auth.role === "technician" ||
      auth.role === "apprentice"
    ) {
      return NextResponse.json(
        {
          error:
            "Dispatch is restricted to office and management roles.",
        },
        { status: 403 },
      );
    }

    const supabase =
      await createSupabaseServerClient();

    const features = await loadFieldOperationsSettings(supabase, auth.companyId);

    const selectedDate =
      request.nextUrl.searchParams.get(
        "date",
      ) ?? getLocalDate();

    if (!validDateKey(selectedDate)) {
      return NextResponse.json(
        {
          error:
            "The selected date is invalid.",
        },
        {
          status: 400,
        },
      );
    }

    const nextDate = addDays(
      selectedDate,
      1,
    );

    const requestedStart=request.nextUrl.searchParams.get("start");
    const requestedEnd=request.nextUrl.searchParams.get("end");
    if((requestedStart!==null||requestedEnd!==null)&&!validDispatchDayRange(selectedDate,requestedStart??"",requestedEnd??""))
      return deny("The selected date bounds are invalid.",400);
    const startOfDay = requestedStart ? new Date(requestedStart).toISOString() : new Date(`${selectedDate}T00:00:00`).toISOString();
    const startOfNextDay = requestedEnd ? new Date(requestedEnd).toISOString() : new Date(`${nextDate}T00:00:00`).toISOString();

    const branchIds = auth.activeBranchId ? [auth.activeBranchId] : auth.accessibleOperationalBranchIds;
    const canManage = canManageDispatch(auth.permissions) && auth.role !== "read_only" && auth.operationsScope !== "own_jobs";
    if(!branchIds.length) return NextResponse.json({date:selectedDate,companyId:auth.companyId,branchId:auth.activeBranchId,rangeStart:startOfDay,rangeEnd:startOfNextDay,technicians:[],jobs:[],assignments:[],events:[],bookingStates:{},jobCount:0,assignmentCount:0,eventCount:0,canManage:false});
    const [
      techniciansResult,
      jobsResult,
      assignmentsResult,
      technicianScopesResult,
      technicianAccessResult,
      staffEventsResult,
    ] = await Promise.all([
      supabase
        .from("company_member_profiles")
        .select(`
          user_id,
          full_name,
          job_title,
          calendar_colour,
          is_active
        `)
        .eq(
          "company_id",
          auth.companyId,
        )
        .eq("is_active", true)
        .order("full_name", {
          ascending: true,
        }),

      supabase
        .from("jobs")
        .select(`
          id,
          job_number,
          status,
          priority,
          engineer_name,
          fault_reported,
          opened_date,
          created_at,
          branch_id,
          customers (
            id,
            contact_name,
            business_name
          ),
          machines (
            id,
            make,
            model,
            registration
          )
        `, {count:"exact"})
        .eq(
          "company_id",
          auth.companyId,
        )
        .in("branch_id", branchIds)
        .not(
          "status",
          "in",
          '("completed","cancelled","canceled","closed","invoiced","void")',
        )
        .order("created_at", {
          ascending: false,
        }).limit(250),

      supabase
        .from("job_assignments")
        .select(`
          id,
          job_id,
          branch_id,
          user_id,
          scheduled_start,
          scheduled_end,
          assignment_status,
          notes,
          created_by,
          created_at,
          updated_at,
          jobs (
            id,
            job_number,
            status,
            priority,
            engineer_name,
            fault_reported,
            opened_date,
            customers (
              id,
              contact_name,
              business_name
            ),
            machines (
              id,
              make,
              model,
              registration
            )
          )
        `, {count:"exact"})
        .eq(
          "company_id",
          auth.companyId,
        )
        .in("branch_id", branchIds)
        .gt(
          "scheduled_end",
          startOfDay,
        )
        .lt(
          "scheduled_start",
          startOfNextDay,
        )
        .order("scheduled_start", {
          ascending: true,
        }),

      supabase
        .from("company_member_branch_scopes")
        .select("user_id,home_branch_id,operations_scope")
        .eq("company_id", auth.companyId),

      supabase
        .from("company_member_branch_access")
        .select("user_id,branch_id")
        .eq("company_id", auth.companyId),
      supabase.from("staff_calendar_events").select("id,user_id,starts_at,ends_at,title,event_type",{count:"exact"})
        .eq("company_id",auth.companyId).in("branch_id",branchIds).lt("starts_at",startOfNextDay).gt("ends_at",startOfDay),
    ]);

    if (techniciansResult.error) {
      throw new Error(
        `Unable to load technicians: ${techniciansResult.error.message}`,
      );
    }

    if (jobsResult.error) {
      throw new Error(
        `Unable to load dispatch jobs: ${jobsResult.error.message}`,
      );
    }

    if (assignmentsResult.error) {
      throw new Error(
        `Unable to load assignments: ${assignmentsResult.error.message}`,
      );
    }
    if (technicianScopesResult.error) throw new Error(`Unable to load technician depot scopes: ${technicianScopesResult.error.message}`);
    if (technicianAccessResult.error) throw new Error(`Unable to load technician depot access: ${technicianAccessResult.error.message}`);

    if(staffEventsResult.error) throw new Error(`Unable to load staff availability: ${staffEventsResult.error.message}`);
    const selectedDepotIds = new Set(auth.activeBranchId ? [auth.activeBranchId] : auth.accessibleOperationalBranchIds);
    const extraAccess = new Map<string, Set<string>>();
    for (const row of technicianAccessResult.data ?? []) {
      const key = String(row.user_id);
      const set = extraAccess.get(key) ?? new Set<string>();
      set.add(String(row.branch_id));
      extraAccess.set(key, set);
    }
    const visibleTechnicianIds = new Set<string>();
    for (const row of technicianScopesResult.data ?? []) {
      const userId = String(row.user_id);
      const scope = String(row.operations_scope ?? "branch");
      const home = row.home_branch_id ? String(row.home_branch_id) : "";
      if (scope === "company") { visibleTechnicianIds.add(userId); continue; }
      if (home && selectedDepotIds.has(home)) { visibleTechnicianIds.add(userId); continue; }
      if (scope === "selected" && [...(extraAccess.get(userId) ?? [])].some((id) => selectedDepotIds.has(id))) visibleTechnicianIds.add(userId);
    }
    const scopesByUser=new Map((technicianScopesResult.data??[]).map(row=>[String(row.user_id),row]));
    const visibleTechnicians = (techniciansResult.data ?? []).filter((row) => visibleTechnicianIds.has(String(row.user_id))).map(row=>({
      ...row, eligibleBranchIds:branchIds.filter(branch=>canReceiveJob(branch,scopesByUser.get(String(row.user_id))??null,[...(extraAccess.get(String(row.user_id))??[])]))
    }));

    const jobs=(jobsResult.data??[]).filter(row=>isOpenDispatchJob(row.status));
    const booked:ReturnType<typeof bookingStates>={};
    const admin=createSupabaseAdmin();
    for(let i=0;i<jobs.length;i+=100){
      const ids=jobs.slice(i,i+100).map(row=>String(row.id));
      const {data,count,error}=await admin.from("job_assignments").select("job_id",{count:"exact"}).eq("company_id",auth.companyId).in("job_id",ids).or("assignment_status.is.null,assignment_status.not.in.(completed,cancelled)").limit(1000);
      if(error)throw new Error("Unable to verify the booking queue.");
      Object.assign(booked,bookingStates(ids,(data??[]) as {job_id:string}[],count));
    }
    const assignmentRows = assignmentsResult.data ?? [];
    type GPS={jobId:string;latitude:number;longitude:number;capturedAt:string;phase:"travel_start"|"arrival"};
    const locationByJobUser=new Map<string,GPS>();
    const liveRows=assignmentRows.filter(row=>["travelling","in_progress"].includes(String(row.assignment_status)));
    if(features.dispatchLocationEnabled&&features.gpsEnabled&&Date.now()>=Date.parse(startOfDay)&&Date.now()<Date.parse(startOfNextDay)){
      // Bound the URL size. Return locations only for a loaded job/engineer pair, never another customer's booking.
      for(let i=0;i<liveRows.length;i+=60){
        const group=liveRows.slice(i,i+60);
        const pairs=new Set(group.map(row=>`${row.job_id}:${row.user_id}`));
        const {data:travelRows,error:travelError}=await supabase.from("job_travel_sessions").select("job_id,technician_user_id,started_at,arrived_at,start_latitude,start_longitude,end_latitude,end_longitude")
          .eq("company_id",auth.companyId).in("technician_user_id",[...new Set(group.map(row=>row.user_id))]).in("job_id",[...new Set(group.map(row=>row.job_id))])
          .gte("started_at",startOfDay).lt("started_at",startOfNextDay).order("started_at",{ascending:false}).limit(1000);
        if(travelError)throw new Error("Unable to load technician locations.");
        for(const row of travelRows??[]){
          const key=`${row.job_id}:${row.technician_user_id}`;
          if(!pairs.has(key)||locationByJobUser.has(key))continue;
          const arrived=row.end_latitude!==null&&row.end_longitude!==null;
          const lat=arrived?row.end_latitude:row.start_latitude,lon=arrived?row.end_longitude:row.start_longitude,capturedAt=arrived?row.arrived_at:row.started_at;
          if(lat===null||lon===null||!capturedAt||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(Number(lat))>90||Math.abs(Number(lon))>180)continue;
          locationByJobUser.set(key,{jobId:String(row.job_id),latitude:Number(lat),longitude:Number(lon),capturedAt:String(capturedAt),phase:arrived?"arrival":"travel_start"});
        }
      }
    }

    const assignmentsWithLocation = assignmentRows.map((assignment) => ({
      ...assignment,
      last_location: ["travelling","in_progress"].includes(String(assignment.assignment_status)) ? locationByJobUser.get(`${assignment.job_id}:${assignment.user_id}`) ?? null : null,
    }));

    return NextResponse.json(
      {
        date: selectedDate,
        technicians:
          visibleTechnicians,
        jobs, bookingStates:booked, jobCount:jobsResult.count, assignmentCount:assignmentsResult.count,
        companyId:auth.companyId, branchId:auth.activeBranchId, eventCount:staffEventsResult.count, events:staffEventsResult.data??[],rangeStart:startOfDay,rangeEnd:startOfNextDay,canManage,
        assignments:
          assignmentsWithLocation,
        fieldOperations: features,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error: unknown) {
    console.error(
      "Unable to load dispatch data:",
      error,
    );

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to load dispatch data.",
      },
      {
        status: 500,
      },
    );
  }
}

const deny = (error:string,status:number)=>NextResponse.json({error},{status});
function asText(value:unknown){return typeof value==="string"?value.trim():"";}
type WriteBody={scope?:{companyId?:unknown;branchId?:unknown};jobId?:unknown;userId?:unknown;scheduledStart?:unknown;scheduledEnd?:unknown;notes?:unknown;assignmentId?:unknown;expected?:BookingVersion;action?:unknown};
async function writeDispatch(request:NextRequest,create:boolean) {
  const gate=await requireApiModule("dispatch");if(gate)return gate;
  try {
    const auth=await getAuthenticatedUserContext();
    if(!auth)return deny("Unauthorised",401);
    if(!canManageDispatch(auth.permissions)||["technician","apprentice","read_only"].includes(auth.role)||auth.operationsScope==="own_jobs")
      return deny("You do not have permission to manage dispatch bookings.",403);
    const branchIds=auth.activeBranchId?[auth.activeBranchId]:auth.accessibleOperationalBranchIds;
    if(!branchIds.length)return deny("No operational depot is available.",403);
    const supabase=await createSupabaseServerClient();
    const admin=createSupabaseAdmin();
    let body:WriteBody;
    try{body=await request.json();if(!body||typeof body!=="object")return deny("Invalid booking request.",400);}catch{return deny("Invalid booking request.",400);}
    if(body.scope?.companyId!==auth.companyId||body.scope?.branchId!==auth.activeBranchId)return deny("The company or depot changed. Reopen Dispatch before continuing.",409);
    const cancel=!create&&body.action==="cancel";
    if(!create&&!cancel&&body.action!=="edit")return deny("Invalid booking action.",400);
    const assignmentId=asText(body.assignmentId);
    let existing: {id:string;job_id:string;user_id:string;branch_id:string;scheduled_start:string;scheduled_end:string;assignment_status:string;updated_at:string|null;notes:string|null}|null=null;
    if(!create){
      if(!assignmentId||!body.expected||typeof body.expected!=="object")return deny("Booking ID and current version are required.",400);
      const result=await supabase.from("job_assignments").select("id,job_id,user_id,branch_id,scheduled_start,scheduled_end,assignment_status,updated_at,notes").eq("company_id",auth.companyId).in("branch_id",branchIds).eq("id",assignmentId).maybeSingle();
      if(result.error)throw new Error(result.error.message);
      if(!result.data)return deny("This booking is no longer available in the selected depot.",404);
      existing=result.data;
      // Assigning through the fetched row avoids using a different visit for the same job.
      if(!existing||!isPlannedBooking(existing.assignment_status)||!sameBookingVersion(existing,body.expected))
        return deny("This booking changed or has already started. Refresh before editing.",409);
    }
    const jobId=create?asText(body.jobId):existing!.job_id;
    if(!jobId)return deny("Select a job.",400);
    const jobResult=await supabase.from("jobs").select("id,status,branch_id").eq("company_id",auth.companyId).in("branch_id",branchIds).eq("id",jobId).maybeSingle();
    if(jobResult.error)throw new Error(jobResult.error.message);
    if(!jobResult.data)return deny("The job is not available in the selected depot.",404);
    const branchId=String(jobResult.data.branch_id??"");
    if(!branchId||!branchIds.includes(branchId)||existing&&existing.branch_id!==branchId)return deny("The booking and job depot do not match.",409);
    if(!cancel&&!isOpenDispatchJob(jobResult.data.status))return deny("Closed jobs cannot be scheduled.",409);
    if(cancel&&existing){
      // Keep an audit trail instead of deleting the row or clearing a legacy engineer field.
      let query=supabase.from("job_assignments").update({assignment_status:"cancelled",updated_at:new Date().toISOString()}).eq("id",existing.id).eq("company_id",auth.companyId).eq("branch_id",branchId).eq("user_id",existing.user_id).eq("scheduled_start",existing.scheduled_start).eq("scheduled_end",existing.scheduled_end).eq("assignment_status",existing.assignment_status);
      query=existing.updated_at?query.eq("updated_at",existing.updated_at):query.is("updated_at",null);
      const {data,error}=await query.select("id").maybeSingle();
      if(error)throw new Error(error.message);
      if(!data)return deny("This booking changed. Refresh before cancelling.",409);
      return NextResponse.json({success:true,message:"Booking cancelled."});
    }
    const userId=asText(body.userId),start=asText(body.scheduledStart),end=asText(body.scheduledEnd);
    const notes=typeof body.notes==="string"?body.notes:null;
    if(!userId||!validBookingWindow(start,end))return deny("Select an engineer and a valid booking of up to seven days.",400);
    if(notes!==null&&notes.length>5000)return deny("Notes must be 5,000 characters or fewer.",400);
    const scheduledStart=new Date(start).toISOString(),scheduledEnd=new Date(end).toISOString();
    // Service-role queries are read-only, after office permission and accessible job/depot checks.
    // They check membership and clashes across depots without exposing other bookings or leave details.
    const [membership,profile,scope,extra,jobBooking]=await Promise.all([
      admin.from("company_members").select("user_id").eq("company_id",auth.companyId).eq("user_id",userId).eq("is_active",true).maybeSingle(),
      admin.from("company_member_profiles").select("user_id").eq("company_id",auth.companyId).eq("user_id",userId).eq("is_active",true).maybeSingle(),
      admin.from("company_member_branch_scopes").select("home_branch_id,operations_scope").eq("company_id",auth.companyId).eq("user_id",userId).maybeSingle(),
      admin.from("company_member_branch_access").select("branch_id").eq("company_id",auth.companyId).eq("user_id",userId),
      create?admin.from("job_assignments").select("id").eq("company_id",auth.companyId).eq("job_id",jobId).or("assignment_status.is.null,assignment_status.not.in.(completed,cancelled)").limit(1):Promise.resolve({data:[],error:null})
    ]);
    const error=membership.error||profile.error||scope.error||extra.error||jobBooking.error;
    if(error)throw new Error("Unable to verify engineer or existing appointments.");
    if(!membership.data||!profile.data||!canReceiveJob(branchId,scope.data,(extra.data??[]).map(row=>String(row.branch_id))))return deny("That engineer is not available in the job's depot.",403);
    if(create&&jobBooking.data?.length)return deny("This job already has an active booking. Open the existing appointment or use Calendar for an additional visit.",409);
    let clash=admin.from("job_assignments").select("id").eq("company_id",auth.companyId).eq("user_id",userId).neq("assignment_status","cancelled").lt("scheduled_start",scheduledEnd).gt("scheduled_end",scheduledStart);
    if(existing)clash=clash.neq("id",existing.id);
    const [bookings,events]=await Promise.all([clash.limit(1),admin.from("staff_calendar_events").select("id").eq("company_id",auth.companyId).eq("user_id",userId).lt("starts_at",scheduledEnd).gt("ends_at",scheduledStart).limit(1)]);
    if(bookings.error||events.error)throw new Error("Unable to check the engineer's schedule.");
    if(bookings.data?.length||events.data?.length)return NextResponse.json({error:"The engineer has another booking or an unavailable period at this time. Choose a different time or engineer.",code:"schedule_clash"},{status:409});
    const now=new Date().toISOString();
    if(create){
      const result=await supabase.from("job_assignments").insert({company_id:auth.companyId,branch_id:branchId,job_id:jobId,user_id:userId,scheduled_start:scheduledStart,scheduled_end:scheduledEnd,assignment_status:"scheduled",notes,created_by:auth.userId,created_at:now,updated_at:now}).select("id").single();
      if(result.error)throw new Error(result.error.message);
      return NextResponse.json({success:true,assignmentId:result.data.id,message:"Job booked."},{status:201});
    }
    // Compare the precise selected assignment; do not reset confirmed work to scheduled or modify the legacy job engineer field.
    let query=supabase.from("job_assignments").update({user_id:userId,scheduled_start:scheduledStart,scheduled_end:scheduledEnd,notes:notes===null?existing!.notes:notes,updated_at:now})
      .eq("company_id",auth.companyId).eq("branch_id",branchId).eq("id",existing!.id).eq("user_id",existing!.user_id).eq("scheduled_start",existing!.scheduled_start).eq("scheduled_end",existing!.scheduled_end).eq("assignment_status",existing!.assignment_status);
    query=existing!.updated_at?query.eq("updated_at",existing!.updated_at):query.is("updated_at",null);
    const result=await query.select("id").maybeSingle();if(result.error)throw new Error(result.error.message);
    if(!result.data)return deny("The booking changed. Refresh before editing.",409);
    return NextResponse.json({success:true,message:"Booking updated."});
  }catch(error){
    console.error("Dispatch write failed:",error);
    return deny("Unable to save the booking. Refresh and review before trying again.",500);
  }
}
export async function POST(request:NextRequest){return writeDispatch(request,true);}
export async function PATCH(request:NextRequest){return writeDispatch(request,false);}
export async function DELETE(){return deny("Use the current Dispatch booking cancellation action.",405);}

function getLocalDate() {
  const date = new Date();

  const offset =
    date.getTimezoneOffset();

  return new Date(
    date.getTime() -
      offset * 60_000,
  )
    .toISOString()
    .slice(0, 10);
}

function addDays(
  dateValue: string,
  days: number,
) {
  const date = new Date(
    `${dateValue}T12:00:00`,
  );

  date.setDate(
    date.getDate() + days,
  );

  return getDateInputValue(
    date,
  );
}

function getDateInputValue(
  date: Date,
) {
  const year =
    date.getFullYear();

  const month = String(
    date.getMonth() + 1,
  ).padStart(2, "0");

  const day = String(
    date.getDate(),
  ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}


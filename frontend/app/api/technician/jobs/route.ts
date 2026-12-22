import { NextRequest, NextResponse } from "next/server";
import { validWorkday } from "@/lib/technician-workday";

import type {
  TechnicianDashboardJob,
  TechnicianDashboardResponse,
} from "@/types/technician";

import {
  dateRange,
  formatDateInput,
  getTechnicianAuth,
} from "../_shared";

type RawAssignment = {
  id: string;
  job_id: string;
  user_id: string;
  assignment_status: string | null;
  notes: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  jobs: RawJob | RawJob[] | null;
};

type RawJob = {
  id: string;
  job_number: string | null;
  customer_id: string | null;
  machine_id: string | null;
  engineer_name: string | null;
  status: string | null;
  priority: string | null;
  fault_reported: string | null;
};

type RawCustomer = {
  id: string;
  business_name: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
};

type RawMachine = {
  id: string;
  make: string | null;
  model: string | null;
  registration: string | null;
  serial_number: string | null;
};

export async function GET(request: NextRequest) {
  try {
    const auth = await getTechnicianAuth();

    if (!auth.user) {
      return NextResponse.json({ error: auth.error }, { status: 401 });
    }

    const selectedDate =
      request.nextUrl.searchParams.get("date") ?? formatDateInput(new Date());

    if (!validWorkday(selectedDate)) return NextResponse.json({ error: "Invalid work date." }, { status: 400 });
    const { start, end } = dateRange(selectedDate);

    let query = auth.supabase
      .from("job_assignments")
      .select(`
        id,
        job_id,
        user_id,
        assignment_status,
        notes,
        scheduled_start,
        scheduled_end,
        jobs (
          id,
          job_number,
          customer_id,
          machine_id,
          engineer_name,
          status,
          priority,
          fault_reported
        )
      `, { count: "exact" })
      .eq("company_id", auth.companyId)
      .gte("scheduled_start", start)
      .lt("scheduled_start", end)
      .neq("assignment_status", "cancelled")
      .order("scheduled_start", { ascending: true }).order("id", { ascending: true }).limit(500);

    if (!auth.isManager) {
      query = query.eq("user_id", auth.user.id);
    }

    const { data, error, count } = await query;

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const assignments = (data ?? []) as unknown as RawAssignment[];
    const jobRows = assignments.map(a => Array.isArray(a.jobs) ? a.jobs[0] : a.jobs).filter((j): j is RawJob => Boolean(j));
    const customerIds = [...new Set(jobRows.map(j=>j.customer_id).filter((id): id is string=>Boolean(id)))];
    const machineIds = [...new Set(jobRows.map(j=>j.machine_id).filter((id): id is string=>Boolean(id)))];
    // Bound URL and response size. Each scoped batch replaces individual per-job requests.
    const chunks = (ids: string[]) => Array.from({length: Math.ceil(ids.length / 80)}, (_,i)=>ids.slice(i*80,(i+1)*80));
    const [customerBatches,machineBatches] = await Promise.all([
      Promise.all(chunks(customerIds).map(ids=>auth.supabase.from("customers").select("id,business_name,contact_name,phone,email").eq("company_id",auth.companyId).in("id",ids))),
      Promise.all(chunks(machineIds).map(ids=>auth.supabase.from("machines").select("id,make,model,registration,serial_number").eq("company_id",auth.companyId).in("id",ids))),
    ]);
    for (const result of [...customerBatches,...machineBatches]) if(result.error) throw new Error(result.error.message);
    const customers = new Map(customerBatches.flatMap(r=>(r.data??[]) as RawCustomer[]).map(c=>[c.id,c]));
    const machines = new Map(machineBatches.flatMap(r=>(r.data??[]) as RawMachine[]).map(m=>[m.id,m]));
    const jobs = assignments.map(assignment=>mapAssignment(assignment,customers,machines));
    const response: TechnicianDashboardResponse = {
      date: selectedDate,
      companyId: auth.companyId,
      teamView: auth.isManager,
      totalAssignments: count ?? null,
      loadedAssignments: assignments.length,
      technician: {
        id: auth.user.id,
        fullName: auth.fullName,
        email: auth.user.email ?? "",
      },
      jobs: jobs.filter((job): job is TechnicianDashboardJob => job !== null),
    };

    return NextResponse.json(
      response,
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("Technician dashboard error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load technician jobs." },
      { status: 500 },
    );
  }
}

function mapAssignment(
  assignment: RawAssignment,
  customers: Map<string, RawCustomer>,
  machines: Map<string, RawMachine>,
): TechnicianDashboardJob | null {
  const job = Array.isArray(assignment.jobs) ? assignment.jobs[0] : assignment.jobs;
  if (!job) return null;
  const customer = job.customer_id ? customers.get(job.customer_id) : undefined;
  const machine = job.machine_id ? machines.get(job.machine_id) : undefined;
  return {
    assignmentId: assignment.id,
    assignmentStatus: assignment.assignment_status ?? "scheduled",
    assignmentNotes: assignment.notes ?? "",
    scheduledStart: assignment.scheduled_start ?? "",
    scheduledEnd:
      assignment.scheduled_end ?? "",
    jobId: job.id,
    jobNumber: job.job_number ?? "Job number pending",
    status: job.status ?? "open",
    priority: job.priority ?? "normal",
    faultReported: job.fault_reported ?? "",
    engineerName: job.engineer_name ?? "",
    customer: customer
      ? {
          id: customer.id,
          name: customer.business_name ?? customer.contact_name ?? "Customer not recorded",
          contactName: customer.contact_name ?? "",
          phone: customer.phone ?? "",
          email: customer.email ?? "",
        }
      : null,
    machine: machine
      ? {
          id: machine.id,
          displayName:
            [machine.make, machine.model].filter(Boolean).join(" ").trim() ||
            "Machine not recorded",
          registration: machine.registration ?? "",
          serialNumber: machine.serial_number ?? "",
        }
      : null,
  };
}
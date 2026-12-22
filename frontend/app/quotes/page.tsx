"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ArrowRight, Plus } from "lucide-react";
import { RegisterControls, RegisterPager, registerControl } from "@/Components/ui/RegisterControls";
import { matchesRegisterSearch, pageWindow, quoteMatchesView, quoteRegisterScope, quoteViews, registerScopeLabel, scopedRegisterHref, type QuoteView } from "@/lib/commercial/worklist";
import WorkspaceHeader from "../../Components/ui/WorkspaceHeader";
import { useRegionalFormatters } from "@/lib/client/use-regional-formatters";

type QuoteStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "accepted"
  | "rejected"
  | "expired"
  | "converted";

type Quote = {
  id: string;
  quote_number: string | null;
  customer_id: string;
  machine_id: string | null;
  converted_job_id: string | null;
  status: QuoteStatus;
  title: string | null;
  quote_date: string;
  expiry_date: string | null;
  subtotal: number;
  vat_total: number;
  total: number;
  revision_number: number;
  created_at: string;
  commercial_type: string | null;
  created_by: string | null;
};

type Customer = {
  id: string;
  name?: string | null;
  company_name?: string | null;
  business_name?: string | null;
  contact_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
};

type Machine = {
  id: string;
  make?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  registration?: string | null;
  registration_number?: string | null;
  serial_number?: string | null;
};

function getCustomerName(customer?: Customer) {
  if (!customer) return "Unknown customer";

  const fullName = [customer.first_name, customer.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return (
    customer.company_name ||
    customer.business_name ||
    customer.name ||
    fullName ||
    customer.contact_name ||
    "Unnamed customer"
  );
}

function getMachineName(machine?: Machine) {
  if (!machine) return "No machine";

  const make = machine.make || machine.manufacturer || "";
  const model = machine.model || "";
  const registration =
    machine.registration || machine.registration_number || "";

  const main = [make, model].filter(Boolean).join(" ").trim();

  if (main && registration) return `${main} · ${registration}`;
  if (main) return main;
  if (registration) return registration;
  if (machine.serial_number) return machine.serial_number;

  return "Unnamed machine";
}

function getStatusClasses(status: QuoteStatus) {
  switch (status) {
    case "draft":
      return "bg-slate-100 text-slate-700";
    case "sent":
      return "bg-blue-100 text-blue-800";
    case "viewed":
      return "bg-violet-100 text-violet-800";
    case "accepted":
      return "bg-green-100 text-green-800";
    case "rejected":
      return "bg-red-100 text-red-800";
    case "expired":
      return "bg-amber-100 text-amber-800";
    case "converted":
      return "bg-emerald-100 text-emerald-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function formatStatus(status: QuoteStatus) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default function QuotesPage() {
  return <Suspense fallback={<p className="p-6 text-sm">Loading quotes…</p>}><QuoteRoute/></Suspense>;
}
function QuoteRoute(){const params=useSearchParams();const requestedScope=params.get("scope")??"";const view=quoteViews.find(v=>v.value===params.get("view"))?.value??"active";return <QuoteRegister key={`${requestedScope}:${view}`} requestedScope={requestedScope} initialView={view}/>;
}

function QuoteRegister({requestedScope,initialView}: {requestedScope:string;initialView:QuoteView}) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [customers, setCustomers] = useState<Record<string, Customer>>({});
  const [machines, setMachines] = useState<Record<string, Machine>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<QuoteView>(initialView);
  const [scope, setScope] = useState(requestedScope);
  const [canCreate, setCanCreate] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const { money, date } = useRegionalFormatters();
  const formatCurrency = money;
  const formatDate = (value: string | null) => value ? date(`${value.slice(0, 10)}T12:00:00`, { day: "2-digit", month: "short", year: "numeric" }) : "—";

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");

    try {
      setCanCreate(false);
      setQuotes([]);
      setCustomers({});
      setMachines({});
      setTotalCount(null);
      const contextResponse = await fetch("/api/auth/company-context", { cache: "no-store" });
      const context = await contextResponse.json();
      if (!contextResponse.ok || !context?.activeCompany?.id || !context?.user?.id) throw new Error(context?.error ?? "Unable to load the active company.");
      const activeCompany = context.activeCompany;
      const role = String(context.user.role ?? "");
      const effectiveRole = ["super_admin", "platform_admin"].includes(context.user.platformRole) ? "company_admin" : role;
      const effectiveScope = quoteRegisterScope(effectiveRole, requestedScope);
      if (effectiveScope === "none") throw new Error("You do not have access to this quote register.");
      setScope(effectiveScope);
      setCanCreate(effectiveRole !== "read_only" && (effectiveRole === "company_admin" || effectiveRole === "administrator" || context.user.permissions?.includes("quotes.manage")));
      let query = supabase.from("quotes").select(
        "id, quote_number, customer_id, machine_id, converted_job_id, status, title, quote_date, expiry_date, subtotal, vat_total, total, revision_number, created_at, commercial_type, created_by",
        { count: "exact" },
      ).eq("company_id", activeCompany.id);
      if (effectiveScope !== "all") query = query.eq("commercial_type", effectiveScope);
      if (role === "salesperson" && effectiveRole === role) query = query.eq("created_by", context.user.id);
      const { data: quoteData, error: quoteError, count } = await query.order("created_at", { ascending: false }).order("id", { ascending: false });
      if (quoteError) throw new Error(quoteError.message);
      const loadedQuotes = (quoteData ?? []) as Quote[];
      setQuotes(loadedQuotes);
      setTotalCount(count);
      setPage(1);

    const customerIds = Array.from(
      new Set(loadedQuotes.map((quote) => quote.customer_id).filter(Boolean)),
    );

    const machineIds = Array.from(
      new Set(
        loadedQuotes
          .map((quote) => quote.machine_id)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const [customerResult, machineResult] = await Promise.all([
      customerIds.length > 0
        ? supabase.from("customers").select("*").eq("company_id", activeCompany.id).in("id", customerIds)
        : Promise.resolve({ data: [], error: null }),
      machineIds.length > 0
        ? supabase.from("machines").select("*").eq("company_id", activeCompany.id).in("id", machineIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (customerResult.error) {
      console.error("Unable to load quote customers:", customerResult.error);
      setErrorMessage(customerResult.error.message);
    }

    if (machineResult.error) {
      console.error("Unable to load quote machines:", machineResult.error);
      setErrorMessage((current) =>
        current
          ? `${current} ${machineResult.error?.message ?? ""}`.trim()
          : machineResult.error?.message ?? "",
      );
    }

    const customerMap = Object.fromEntries(
      ((customerResult.data ?? []) as Customer[]).map((customer) => [
        customer.id,
        customer,
      ]),
    );

    const machineMap = Object.fromEntries(
      ((machineResult.data ?? []) as Machine[]).map((machine) => [
        machine.id,
        machine,
      ]),
    );

      setCustomers(customerMap);
      setMachines(machineMap);
    } catch (error) {
      console.error("Unable to load quotes:", error);
      setQuotes([]);
      setCustomers({});
      setMachines({});
      setErrorMessage(error instanceof Error ? error.message : "Unable to load quotes.");
    } finally {
      setLoading(false);
    }
  }, [requestedScope]);

  useEffect(() => {
    void loadQuotes();
  }, [loadQuotes]);

  const filteredQuotes = useMemo(() => {
    const rows = quotes.filter(quote => quoteMatchesView(quote.status, statusFilter) && matchesRegisterSearch(searchTerm, [
      quote.quote_number, quote.title, getCustomerName(customers[quote.customer_id]), quote.machine_id ? getMachineName(machines[quote.machine_id]) : "", quote.status,
    ]));
    if (sort === "oldest") return rows.reverse();
    if (sort === "value") return rows.sort((a,b) => Number(b.total) - Number(a.total));
    if (sort === "customer") return rows.sort((a,b) => getCustomerName(customers[a.customer_id]).localeCompare(getCustomerName(customers[b.customer_id])));
    return rows;
  }, [quotes, customers, machines, searchTerm, statusFilter, sort]);
  const window = pageWindow(filteredQuotes, page, pageSize);
  const views = quoteViews.map(view => ({...view, count: quotes.filter(q => quoteMatchesView(q.status, view.value)).length}));
  const draftCount = views.find(v => v.value === "draft")?.count ?? 0;
  const awaitingCount = views.find(v => v.value === "awaiting")?.count ?? 0;
  const acceptedValue = quotes.filter(q => q.status === "accepted").reduce((sum,q) => sum + Number(q.total ?? 0), 0);
  const openValue = quotes.filter(q => quoteMatchesView(q.status, "active")).reduce((sum,q) => sum + Number(q.total ?? 0), 0);
  function selectView(view: QuoteView) { setStatusFilter(view); setPage(1); }

  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      <WorkspaceHeader title="Quotes" eyebrow={registerScopeLabel(scope)} description="Track estimates from draft to acceptance and conversion." actions={canCreate ? <Link href={scopedRegisterHref("/quotes/new", scope)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white"><Plus size={18}/> New quote</Link> : undefined}/>
      {errorMessage && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{errorMessage}</p>}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {([{label:"Draft quotes", value:String(draftCount), view:"draft"}, {label:"Awaiting response",value:String(awaitingCount),view:"awaiting"}, {label:"Accepted value",value:formatCurrency(acceptedValue),view:"accepted"}, {label:"Active quote value",value:formatCurrency(openValue),view:"active"}] as const).map(metric => <button key={metric.view} type="button" onClick={() => selectView(metric.view)} aria-pressed={statusFilter === metric.view} className={`rounded-xl border bg-[var(--surface-raised)] p-4 text-left transition hover:bg-[var(--surface-muted)] ${statusFilter === metric.view ? "border-emerald-600 ring-1 ring-emerald-600" : "border-[var(--border)]"}`}><p className="text-xs font-semibold text-[var(--text-secondary)]">{metric.label}</p><p className="mt-2 text-xl font-bold tabular-nums text-[var(--text-primary)] sm:text-2xl">{loading ? "–" : metric.value}</p></button>)}
      </div>
      <section aria-label="Quote register" className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm">
        <RegisterControls views={views} selected={statusFilter} onView={selectView} search={searchTerm} onSearch={value=>{setSearchTerm(value);setPage(1);}} loading={loading} onRefresh={()=>void loadQuotes()} placeholder="Find quote, customer or machine">
          <select aria-label="Sort quotes" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}} className={registerControl}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="value">Highest value</option><option value="customer">Customer A–Z</option></select>
          <button type="button" className={registerControl} onClick={()=>{selectView("all");setSearchTerm("");setSort("newest");}}>Clear</button>
        </RegisterControls>
        {!loading && totalCount !== null && totalCount > quotes.length && <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Showing the newest {quotes.length} of {totalCount} accessible quotes. Counts and values cover loaded quotes only.</p>}
        {loading ? <p role="status" className="p-12 text-center text-[var(--text-secondary)]">Loading quotes…</p> : !window.rows.length ? <p className="p-12 text-center text-[var(--text-secondary)]">{errorMessage ? "No results available." : "No matching quotes. Change the filters or create a quote."}</p> :
        <>
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.75fr)_24px] gap-3 bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] xl:grid"><span>Quote / title</span><span>Customer / machine</span><span>Date / expiry</span><span>Total / status</span><span/></div>
          <ul className="divide-y divide-[var(--border)]">
            {window.rows.map(quote => <li key={quote.id}>
              <Link prefetch={false} href={scopedRegisterHref(`/quotes/${quote.id}`,scope)} className="group grid gap-2 px-4 py-3.5 text-sm hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-600 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,.75fr)_24px] xl:items-center xl:gap-3">
                <div className="min-w-0"><p className="font-bold text-[var(--text-primary)]">{quote.quote_number || "Draft quote"}</p><p className="mt-1 break-words text-[var(--text-secondary)]">{quote.title || "Untitled quote"}{quote.revision_number>1 ? ` · Rev ${quote.revision_number}` : ""}</p></div>
                <div className="min-w-0"><p className="font-semibold break-words">{getCustomerName(customers[quote.customer_id])}</p><p className="mt-1 break-words text-[var(--text-secondary)]">{quote.machine_id ? getMachineName(machines[quote.machine_id]) : "No machine"}</p></div>
                <div><p>{formatDate(quote.quote_date)}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Expires {formatDate(quote.expiry_date)}</p></div>
                <div className="space-y-1"><p className="font-bold tabular-nums">{formatCurrency(quote.total)}</p><span className={`inline-flex rounded-md px-2 py-1 text-xs font-semibold ${getStatusClasses(quote.status)}`}>{formatStatus(quote.status)}</span></div><ArrowRight size={17} className="hidden text-[var(--text-muted)] xl:block"/>
              </Link>
              <div className="flex flex-wrap gap-4 px-4 pb-3 text-xs font-semibold text-[var(--text-secondary)]">
                {customers[quote.customer_id] && <Link href={`/customers/${quote.customer_id}`} className="hover:underline">Customer record</Link>}
                {quote.machine_id && machines[quote.machine_id] && <Link href={`/customers/${quote.customer_id}/machines/${quote.machine_id}`} className="hover:underline">Machine record</Link>}
                {quote.converted_job_id && <Link href={`/jobs/${quote.converted_job_id}`} className="hover:underline">Open linked job</Link>}
              </div>
            </li>)}
          </ul>
          <RegisterPager page={window.currentPage} pages={window.pages} first={window.first} last={window.last} count={filteredQuotes.length} size={pageSize} onPage={setPage} onSize={n=>{setPageSize(n);setPage(1);}}/>
        </>}
      </section>
    </main>
  );
}

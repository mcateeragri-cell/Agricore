"use client";

import Link from "next/link";
import WorkspaceHeader from "@/Components/ui/WorkspaceHeader";
import {useNavigationUser} from "@/Components/navigation/use-navigation-user";
import {officeRights} from "@/lib/service/office-review";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { RegisterControls, RegisterPager, registerControl } from "@/Components/ui/RegisterControls";
import { dateOnlyLocal, invoiceAmount, invoiceBalance, invoiceIsOverdue, invoiceMatchesView, invoiceRegisterTotals, invoiceViews, matchesRegisterSearch, normaliseRegisterStatus, pageWindow, registerScopeLabel, scopedRegisterHref, type InvoiceView } from "@/lib/commercial/worklist";
import { useSearchParams } from "next/navigation";
import { useRegionalFormatters } from "@/lib/client/use-regional-formatters";

type InvoiceRow = {
  id: string;
  invoice_number: string;
  customer_name: string | null;
  status: string;
  issue_date: string | null;
  due_date: string | null;
  paid_at: string | null;
  subtotal: number | string | null;
  vat_amount: number | string | null;
  total: number | string | null;
  amount_paid: number | string | null;
  commercial_type: string | null;
};

type InvoiceResponse = {
  invoices?: InvoiceRow[];
  totalCount?: number | null;
  effectiveScope?: string;
  error?: string;
};

type PeriodKey =
  | "today"
  | "this_week"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "this_year"
  | "all_time"
  | "custom";

type DateRange = {
  start: Date | null;
  end: Date | null;
};

type InvoiceTotals = {
  totalInvoiced: number;
  outstanding: number;
  paid: number;
  drafts: number;
  incomplete: boolean;
};

const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "Today",
  this_week: "This week",
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  this_year: "This year",
  all_time: "All time",
  custom: "Custom range",
};

export default function InvoicesPage() {
  const params = useSearchParams();
  const scope = params.get("scope") ?? "";
  const view = invoiceViews.find(item=>item.value===params.get("view"))?.value ?? "all";
  return <InvoiceRegister key={scope+":"+view} scope={scope} initialView={view}/>;
}

function InvoiceRegister({scope,initialView}: {scope:string;initialView:InvoiceView}) {
  const {userState}=useNavigationUser();
  const canPrepare=!!userState.branchAccess&&officeRights(userState.role??"",userState.permissions,userState.branchAccess.operationsScope).canInvoice&&userState.enabledFeatures.includes("jobs")&&userState.enabledFeatures.includes("invoices");
  const [effectiveScope,setEffectiveScope] = useState(scope);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceView>(initialView);
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState(initialView==="due"?"due":initialView==="outstanding"?"balance":"newest");
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const today = dateOnlyLocal();
  const [period, setPeriod] = useState<PeriodKey>(initialView === "all" ? "this_month" : "all_time");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const { money, date } = useRegionalFormatters();
  const formatMoney = money;
  const formatDate = (value: string | null) => value ? date(`${value.slice(0, 10)}T12:00:00`, { day: "2-digit", month: "short", year: "numeric" }) : "—";

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(scope ? `/api/invoices?scope=${encodeURIComponent(scope)}` : "/api/invoices", {
        cache: "no-store",
      });

      const body = (await response.json()) as InvoiceResponse;

      if (!response.ok) {
        throw new Error(
          body.error ?? "Unable to load invoices.",
        );
      }

      setInvoices(body.invoices ?? []);
      setTotalCount(body.totalCount ?? null);
      setEffectiveScope(body.effectiveScope ?? scope);
      setPage(1);
    } catch (caughtError) {
      setInvoices([]);
      setTotalCount(null);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to load invoices.",
      );
    } finally {
      setLoading(false);
    }
  }, [scope]);
  useEffect(() => { void loadInvoices(); }, [loadInvoices]);

  const selectedRange = useMemo(
    () => getDateRange(period, customStart, customEnd),
    [period, customStart, customEnd],
  );

  const previousRange = useMemo(
    () => getPreviousDateRange(period, selectedRange),
    [period, selectedRange],
  );

  const periodInvoices = useMemo(
    () =>
      invoices.filter((invoice) =>
        isDateInRange(invoice.issue_date, selectedRange),
      ),
    [invoices, selectedRange],
  );

  const filteredInvoices = useMemo(() => {
    const rows = periodInvoices.filter(row => invoiceMatchesView(row, statusFilter, today) &&
      matchesRegisterSearch(searchTerm, [row.invoice_number, row.customer_name, row.status, row.commercial_type]));
    if (sort === "oldest") return rows.reverse();
    if (sort === "balance") return rows.sort((a,b)=>(invoiceBalance(b) ?? -1) - (invoiceBalance(a) ?? -1));
    if (sort === "due") return rows.sort((a,b)=>(a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    return rows;
  }, [periodInvoices,statusFilter,today,searchTerm,sort]);
  const views = invoiceViews.map(view=>({...view,count:periodInvoices.filter(row=>invoiceMatchesView(row,view.value,today)).length}));
  const overdueAll = invoices.filter(row=>invoiceIsOverdue(row,today));
  const outstandingAll = invoices.filter(row=>(invoiceBalance(row) ?? 0)>0);
  const overdueBalance = overdueAll.reduce((sum,row)=>sum+Math.round((invoiceBalance(row) ?? 0)*100),0)/100;
  const outstandingBalance = outstandingAll.reduce((sum,row)=>sum+Math.round((invoiceBalance(row) ?? 0)*100),0)/100;
  const window = pageWindow(filteredInvoices,page,pageSize);
  function selectView(view:InvoiceView) {setStatusFilter(view);setPage(1);}
  function showAllDates(view:InvoiceView) {setPeriod("all_time");selectView(view);setSearchTerm("");setSort(view==="due"?"due":"balance");}
  const totals = useMemo(
    () => calculateTotals(invoices, selectedRange),
    [invoices, selectedRange],
  );

  const previousTotals = useMemo(
    () =>
      previousRange
        ? calculateTotals(invoices, previousRange)
        : null,
    [invoices, previousRange],
  );

  const selectedPeriodLabel =
    period === "custom"
      ? formatRangeLabel(selectedRange)
      : PERIOD_LABELS[period];

  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      <WorkspaceHeader title="Invoices" eyebrow={registerScopeLabel(effectiveScope)} description="Find invoices, review draft work and follow up outstanding payments." actions={<>
        {canPrepare&&["all","service"].includes(effectiveScope)&&<Link href="/invoices/from-job" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#103d2e] px-4 py-2 text-sm font-semibold text-white">Prepare job invoices <ArrowRight size={16}/></Link>}
        <select aria-label="Reporting period" className={registerControl} value={period} onChange={e=>{setPeriod(e.target.value as PeriodKey);setPage(1);}}>{Object.entries(PERIOD_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      </>} />
      {period === "custom" && <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-3">
        <label className="text-sm font-semibold">From <input type="date" className={`${registerControl} ml-2`} value={customStart} max={customEnd || undefined} onChange={e=>{setCustomStart(e.target.value);setPage(1);}}/></label>
        <label className="text-sm font-semibold">To <input type="date" className={`${registerControl} ml-2`} value={customEnd} min={customStart || undefined} onChange={e=>{setCustomEnd(e.target.value);setPage(1);}}/></label>
        {customStart && customEnd && customStart>customEnd && <p role="alert" className="text-sm text-red-700">The end date must be on or after the start date.</p>}
      </div>}
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {!loading && totalCount !== null && totalCount>invoices.length && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Showing the newest {invoices.length} of {totalCount} accessible invoices. All figures and searches cover loaded records only.</p>}
      {!loading && !error && invoices.some(row=>invoiceBalance(row)===null || (row.status!=="draft" && row.status!=="void" && invoiceAmount(row.total)===null)) && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Some invoice balances or statuses are unavailable. Totals may be incomplete; review the affected records before making financial decisions.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className="rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-4 text-left hover:border-emerald-600" onClick={()=>showAllDates("outstanding")}><p className="text-xs font-semibold text-[var(--text-secondary)]">Outstanding · all loaded dates</p><p className="mt-2 text-2xl font-bold tabular-nums">{loading || error ? "–" : formatMoney(outstandingBalance)}</p><p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)]">{outstandingAll.length} invoices <ArrowRight size={13}/></p></button>
        <button type="button" className="rounded-xl border border-red-200 bg-[var(--surface-raised)] p-4 text-left hover:border-red-500" onClick={()=>showAllDates("due")}><p className="text-xs font-semibold text-red-700 dark:text-red-300">Overdue · all loaded dates</p><p className="mt-2 text-2xl font-bold tabular-nums text-red-700 dark:text-red-300">{loading || error ? "–" : formatMoney(overdueBalance)}</p><p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)]">{overdueAll.length} invoices to review <ArrowRight size={13}/></p></button>
      </div>
      <section aria-label="Reporting period totals">
        <div className="mb-2 flex flex-wrap justify-between gap-1 text-xs text-[var(--text-secondary)]"><span className="font-semibold">{selectedPeriodLabel}</span><span>Invoice ledger only; paid figure counts fully paid invoices by payment date, not all receipts.</span></div>
        <div className="ui-compact-metrics">
          <SummaryCard label="Approved / issued value" value={loading || error ? "–" : formatMoney(totals.totalInvoiced)} trend={loading || error || totals.incomplete || previousTotals?.incomplete || (totalCount!==null && totalCount>invoices.length) ? null : calculateTrend(totals.totalInvoiced,previousTotals?.totalInvoiced)}/>
          <SummaryCard label="Outstanding on period invoices" value={loading || error ? "–" : formatMoney(totals.outstanding)} trend={null}/>
          <SummaryCard label="Fully paid in period" value={loading || error ? "–" : formatMoney(totals.paid)} trend={loading || error || totals.incomplete || previousTotals?.incomplete || (totalCount!==null && totalCount>invoices.length) ? null : calculateTrend(totals.paid,previousTotals?.paid)}/>
          <SummaryCard label="Draft invoices" value={loading || error ? "–" : String(totals.drafts)} trend={null}/>
        </div>
      </section>
      <section aria-label="Invoice register" className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] shadow-sm">
        <RegisterControls views={views} selected={statusFilter} onView={selectView} search={searchTerm} onSearch={value=>{setSearchTerm(value);setPage(1);}} loading={loading} onRefresh={()=>void loadInvoices()} placeholder="Find invoice or customer">
          <select aria-label="Sort invoices" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}} className={registerControl}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="due">Earliest due date</option><option value="balance">Largest balance</option></select>
          <button type="button" className={registerControl} onClick={()=>{selectView("all");setSearchTerm("");setSort("newest");}}>Clear</button>
        </RegisterControls>
        {loading ? <p role="status" className="p-12 text-center text-[var(--text-secondary)]">Loading invoices…</p> : !window.rows.length ? <p className="p-12 text-center text-[var(--text-secondary)]">{error?"Unable to load invoices. Use refresh to retry.":"No matching invoices. Change the search, dates or status."}</p> :
          <>
            <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,.9fr)_minmax(0,.75fr)_minmax(0,.75fr)_24px] gap-3 bg-[var(--surface-muted)] px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] xl:grid"><span>Invoice / status</span><span>Customer</span><span>Issued / due</span><span>Total</span><span>Outstanding</span><span/></div>
            <ul className="divide-y divide-[var(--border)]">
              {window.rows.map(row=>{const balance=invoiceBalance(row);const overdue=invoiceIsOverdue(row,today);return <li key={row.id}><Link href={scopedRegisterHref(`/invoices/${row.id}`,effectiveScope)} prefetch={false} className="group grid gap-2 px-4 py-3.5 text-sm hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-emerald-600 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,.9fr)_minmax(0,.75fr)_minmax(0,.75fr)_24px] xl:items-center xl:gap-3">
                <div className="min-w-0"><p className="font-bold break-words">{row.invoice_number}</p><div className="mt-1"><StatusBadge status={row.status}/></div></div>
                <p className="min-w-0 font-semibold break-words">{row.customer_name || "No customer"}</p>
                <div><p>{formatDate(row.issue_date)}</p><p className={`mt-1 text-xs ${overdue?"font-semibold text-red-700 dark:text-red-300":"text-[var(--text-secondary)]"}`}>{overdue?"Overdue ":"Due "}{formatDate(row.due_date)}</p></div>
                <div><p className="text-xs text-[var(--text-muted)] xl:hidden">Total</p><p className="font-semibold tabular-nums">{invoiceAmount(row.total)===null ? "—" : formatMoney(invoiceAmount(row.total)!)}</p></div>
                <div><p className="text-xs text-[var(--text-muted)] xl:hidden">Outstanding</p><p className={`font-bold tabular-nums ${overdue?"text-red-700 dark:text-red-300":""}`}>{balance===null?"Unavailable":normaliseRegisterStatus(row.status)==="draft"?"Draft":formatMoney(balance)}</p></div>
                <ArrowRight size={17} className="hidden text-[var(--text-muted)] xl:block"/>
              </Link></li>})}
            </ul>
            <RegisterPager page={window.currentPage} pages={window.pages} first={window.first} last={window.last} count={filteredInvoices.length} size={pageSize} onPage={setPage} onSize={n=>{setPageSize(n);setPage(1);}}/>
          </>}
      </section>
    </main>
  );
}

function SummaryCard({
  label,
  value,
  trend,
}: {
  label: string;
  value: string;
  trend: number | null;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>

      <p className="mt-2 text-2xl font-bold text-slate-950">
        {value}
      </p>

      {trend !== null ? (
        <p
          className={`mt-2 text-xs font-semibold ${
            trend > 0
              ? "text-emerald-700"
              : trend < 0
                ? "text-rose-700"
                : "text-slate-500"
          }`}
        >
          {trend > 0 ? "▲" : trend < 0 ? "▼" : "—"}{" "}
          {trend === 0 ? "No change" : `${Math.abs(trend).toFixed(0)}% vs previous period`}
        </p>
      ) : (
        <p className="mt-2 text-xs text-slate-400">
          No previous-period comparison
        </p>
      )}
    </article>
  );
}

function StatusBadge({ status }: { status: string }) {
  const normalised = normaliseStatus(status);

  const classes: Record<string, string> = {
    draft: "bg-slate-100 text-slate-700",
    approved: "bg-blue-100 text-blue-800",
    sent: "bg-amber-100 text-amber-800",
    part_paid: "bg-orange-100 text-orange-800",
    paid: "bg-emerald-100 text-emerald-800",
    overdue: "bg-red-100 text-red-800",
    void: "bg-slate-200 text-slate-600",
  };

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
        classes[normalised] ?? "bg-slate-100 text-slate-700"
      }`}
    >
      {displayStatus(normalised)}
    </span>
  );
}

function calculateTotals(invoices: InvoiceRow[], range: DateRange): InvoiceTotals {
  return invoiceRegisterTotals(
    invoices.filter(row=>isDateInRange(row.issue_date,range)),
    invoices.filter(row=>normaliseRegisterStatus(row.status)==="paid" && isDateInRange(row.paid_at,range)),
  );
}

function getDateRange(
  period: PeriodKey,
  customStart: string,
  customEnd: string,
): DateRange {
  const now = startOfDay(new Date());

  if (period === "all_time") {
    return { start: null, end: null };
  }

  if (period === "custom") {
    return {
      start: parseDateOnly(customStart),
      end: customEnd ? endOfDay(parseDateOnly(customEnd)) : null,
    };
  }

  if (period === "today") {
    return { start: now, end: endOfDay(now) };
  }

  if (period === "this_week") {
    const day = now.getDay();
    const daysSinceMonday = day === 0 ? 6 : day - 1;
    const start = addDays(now, -daysSinceMonday);
    return { start, end: endOfDay(addDays(start, 6)) };
  }

  if (period === "this_month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = endOfDay(
      new Date(now.getFullYear(), now.getMonth() + 1, 0),
    );
    return { start, end };
  }

  if (period === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = endOfDay(
      new Date(now.getFullYear(), now.getMonth(), 0),
    );
    return { start, end };
  }

  if (period === "this_quarter") {
    const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), quarterStartMonth, 1);
    const end = endOfDay(
      new Date(now.getFullYear(), quarterStartMonth + 3, 0),
    );
    return { start, end };
  }

  const start = new Date(now.getFullYear(), 0, 1);
  const end = endOfDay(new Date(now.getFullYear(), 11, 31));
  return { start, end };
}

function getPreviousDateRange(
  period: PeriodKey,
  range: DateRange,
): DateRange | null {
  if (
    period === "all_time" ||
    period === "custom" ||
    !range.start ||
    !range.end
  ) {
    return null;
  }

  const duration = range.end.getTime() - range.start.getTime() + 1;
  const previousEnd = new Date(range.start.getTime() - 1);
  const previousStart = new Date(previousEnd.getTime() - duration + 1);

  return {
    start: startOfDay(previousStart),
    end: endOfDay(previousEnd),
  };
}

function isDateInRange(
  value: string | null,
  range: DateRange,
) {
  if (!range.start && !range.end) {
    return true;
  }

  const date = parseDateOnly(value);

  if (!date) {
    return false;
  }

  if (range.start && date < range.start) {
    return false;
  }

  if (range.end && date > range.end) {
    return false;
  }

  return true;
}

function parseDateOnly(value: string | null) {
  if (!value) {
    return null;
  }

  const datePart = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);

  if (!match) {
    const fallback = new Date(value);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );

  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date) {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
}

function endOfDay(date: Date | null) {
  if (!date) {
    return null;
  }

  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );
}

function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function calculateTrend(
  current: number,
  previous: number | undefined,
) {
  if (previous === undefined) {
    return null;
  }

  if (previous === 0) {
    return current === 0 ? 0 : null;
  }

  return ((current - previous) / previous) * 100;
}

function formatRangeLabel(range: DateRange) {
  if (!range.start && !range.end) {
    return "Custom range";
  }

  if (range.start && range.end) {
    return `${formatDisplayDate(range.start)} – ${formatDisplayDate(range.end)}`;
  }

  if (range.start) {
    return `From ${formatDisplayDate(range.start)}`;
  }

  return `Up to ${formatDisplayDate(range.end as Date)}`;
}

function formatDisplayDate(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function normaliseStatus(value: string) {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function displayStatus(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}


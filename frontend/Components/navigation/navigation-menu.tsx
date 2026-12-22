"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { useEnquiryCount } from "./use-enquiry-count";

import { administrationItems, financeNavigationItems } from "./navigation-data";
import SidebarIcon from "./sidebar-icon";
import { moduleKeyForPath } from "@/lib/modules/routes";
import { bestNavigationHref, isLinkActive } from "./navigation-match";
export { isLinkActive } from "./navigation-match";
import type {
  AdministrationItem,
  NavigationItem,
  UserNavigationState,
} from "./navigation-types";
import {
  canViewFinancialInformation,
  isFieldRole,
} from "./navigation-types";

type NavigationMenuProps = {
  pathname: string;
  userState: UserNavigationState;
  loading: boolean;
  onNavigate?: () => void;
  compact?: boolean;
  onExpand?: () => void;
  mobile?: boolean;
};

type SectionKey = "work" | "customers" | "sales" | "parts" | "reporting" | "finance" | "administration";

export default function NavigationMenu({
  pathname,
  userState,
  loading,
  onNavigate,
  compact = false,
  onExpand,
  mobile = false,
}: NavigationMenuProps) {
  const { allowed: canViewEnquiries, newCount: enquiryCount } = useEnquiryCount(userState, loading, mobile);
  const canViewMoney = canViewFinancialInformation(userState);
  const fieldRole = isFieldRole(userState.role);

  const hasFullAccess =
    userState.platformRole === "super_admin" ||
    userState.platformRole === "platform_admin" ||
    userState.role === "company_admin" ||
    userState.role === "administrator";

  const canViewServiceProgrammes =
    hasFullAccess ||
    userState.permissions.includes("service_programmes.view") ||
    userState.permissions.includes("service_programmes.manage");

  const canUseAiDiagnostics =
    userState.enabledFeatures.includes("ai_diagnostics") &&
    (hasFullAccess || userState.permissions.includes("ai_diagnostics.use"));

  const canUseMachinerySales =
    userState.enabledFeatures.includes("machinery_sales_crm") &&
    (hasFullAccess ||
      userState.permissions.includes("sales.view") ||
      userState.permissions.includes("sales.manage"));

  const canUseAtlas =
    userState.enabledFeatures.includes("atlas_intelligence") && !fieldRole;

  const canUseFinancialControl =
    userState.platformRole === "super_admin" ||
    userState.platformRole === "platform_admin" ||
    userState.enabledFeatures.includes("financial_control");

  const role = userState.role;
  const isAdmin = hasFullAccess;
  const isService = role === "service_manager";
  const isSales = role === "sales_manager" || role === "salesperson";
  const isParts = role === "parts_manager" || role === "parts_advisor";
  const isOffice = role === "office";
  const isReadOnly = role === "read_only";

  const canUseConnect =
    userState.enabledFeatures.includes("agricore_connect_private") &&
    !loading &&
    !!userState.activeCompany &&
    userState.branchAccess?.operationsScope !== "own_jobs" &&
    ["company_admin", "administrator", "service_manager"].includes(
      userState.role ?? ""
    );

const primaryItems = useMemo<NavigationItem[]>(() => {
    const items: NavigationItem[] = [
      { name: "Dashboard", href: "/dashboard", icon: "dashboard" },
    ];

    if (canUseConnect) {
      items.push({
        name: "AgriCore Connect",
        href: "/connect",
        icon: "machines",
      });
    }

    return items;
}, [canUseConnect]);

  const workItems = useMemo<NavigationItem[]>(() => {
    const items: NavigationItem[] = [];
    if (canViewEnquiries && !fieldRole) items.push({ name: "Enquiries", href: "/enquiries", icon: "communications", enquiryCount: enquiryCount ?? undefined });
    if (isSales || isParts) return items;
    if (userState.enabledFeatures.includes("jobs")) items.push({ name: "Jobs", href: "/jobs", icon: "jobs" });
    if (userState.enabledFeatures.includes("dispatch") && (isAdmin || isService || isOffice)) items.push({ name: "Dispatch", href: "/dispatch", icon: "calendar" });
    if (userState.enabledFeatures.includes("calendar")) items.push({ name: "Calendar", href: "/calendar", icon: "calendar" });
    if (userState.enabledFeatures.includes("service_programmes") && canViewServiceProgrammes) items.push({ name: "Service Programmes", href: "/service-programmes", icon: "service" });
    if (canUseAiDiagnostics) items.push({ name: "AI Diagnostics", href: "/ai-diagnostics", icon: "diagnostics" });
    if (isAdmin || isService || isOffice) items.push({ name: "Quotes", href: "/quotes?scope=service", icon: "quotes" }, { name: "Invoices", href: "/invoices?scope=service", icon: "invoices" });
    return items;
  }, [canViewEnquiries, enquiryCount, fieldRole, canUseAiDiagnostics, canViewServiceProgrammes, isAdmin, isOffice, isParts, isSales, isService, userState.enabledFeatures]);

  const customerItems = useMemo<NavigationItem[]>(() => {
    if (fieldRole) return [];
    return [
      { name: "Customers", href: "/customers", icon: "customers" },
      { name: "Machines", href: "/machines", icon: "machines" },
    ];
  }, [fieldRole]);

  const salesItems = useMemo<NavigationItem[]>(() => {
    if (!(isAdmin || isOffice || isSales) || !canUseMachinerySales) return [];
    const items: NavigationItem[] = [{ name: "Machinery Sales", href: "/sales", icon: "sales" }];
    if (isSales) items.push({ name: "Quotes", href: "/quotes?scope=machinery_sale", icon: "quotes" }, { name: "Invoices", href: "/invoices?scope=machinery_sale", icon: "invoices" });
    return items;
  }, [canUseMachinerySales, isAdmin, isOffice, isSales]);

  const partsItems = useMemo<NavigationItem[]>(() => {
    // Dealership principle:
    // Service management can see operational stock availability for workshop planning,
    // but Parts commercial, purchasing and stock-control actions remain with Parts/Office/Admin.
    if (!(isAdmin || isOffice || isParts || isService)) return [];

    const items: NavigationItem[] = [];
    if (userState.enabledFeatures.includes("stock")) {
      if (isService) {
        items.push({ name: "Stock", href: "/stock", icon: "stock" });
      } else {
        items.push(
          { name: "Counter Sale", href: "/stock/counter-sale", icon: "invoices" },
          { name: "Stock", href: "/stock", icon: "stock" },
          { name: "Suppliers", href: "/stock/suppliers", icon: "stock" },
          { name: "Purchase Orders", href: "/stock/purchase-orders", icon: "stock" },
        );
      }
    }

    if (isParts) {
      items.push(
        { name: "Quotes", href: "/quotes?scope=parts", icon: "quotes" },
        { name: "Invoices", href: "/invoices?scope=parts", icon: "invoices" },
      );
    }

    return items;
  }, [isAdmin, isOffice, isParts, isService, userState.enabledFeatures]);

  const reportingItems = useMemo<NavigationItem[]>(() => {
    if (fieldRole) return [];
    const items: NavigationItem[] = [];
    if (userState.enabledFeatures.includes("reports") && (isAdmin || isOffice || isService || isSales || isParts || isReadOnly)) items.push({ name: "Reports", href: "/reports", icon: "reports" });
    if (canUseAtlas && (isAdmin || isOffice)) items.push({ name: "Intelligence", href: "/intelligence", icon: "diagnostics" });
    // Service quotes/invoices already live under Work; avoid duplicate destinations.
    if (isReadOnly) items.unshift({ name: "Quotes", href: "/quotes", icon: "quotes" }, { name: "Invoices", href: "/invoices", icon: "invoices" });
    return items;
  }, [canUseAtlas, fieldRole, isAdmin, isOffice, isParts, isReadOnly, isSales, isService, userState.enabledFeatures]);

  const visibleAdministrationItems = useMemo(() => {
    const multiBranchEnabled = userState.enabledFeatures.includes("multi_branch");
    return administrationItems.filter((item) => {
      const branchFeatureItem = item.href === "/settings/branches" || item.href.startsWith("/enterprise/");
      if (branchFeatureItem && !multiBranchEnabled) return false;
      if (
        (item.href === "/administration/manufacturers" ||
          item.href === "/administration/service-templates") &&
        !userState.enabledFeatures.includes("service_programmes")
      ) return false;
      if (item.href === "/settings/dashboard" && !userState.enabledFeatures.includes("dashboard_builder")) return false;
      if (item.href === "/administration/communications" && !userState.enabledFeatures.includes("communications")) return false;
      if (item.href === "/administration/atlas" && !userState.enabledFeatures.includes("atlas_intelligence")) return false;
      if (hasFullAccess) return true;
      return item.permissions.some((permission) => userState.permissions.includes(permission));
    });
  }, [hasFullAccess, userState.enabledFeatures, userState.permissions]);

  // Surface only links already permitted by the existing role/feature rules.
  // A disabled module is never a shortcut.
  const available = <T extends NavigationItem>(items: T[]): T[] => items.filter(item => {
    const feature = moduleKeyForPath(item.href.split("?")[0]);
    return !feature || userState.enabledFeatures.includes(feature);
  });
  const allSections: { key: SectionKey; label: string; icon: NavigationItem["icon"]; items: NavigationItem[] }[] = [
    { key: "work", label: "Service", icon: "jobs", items: available(workItems) },
    { key: "customers", label: "Customers & fleet", icon: "machines", items: available(customerItems) },
    { key: "sales", label: "Machinery sales", icon: "sales", items: available(salesItems) },
    { key: "parts", label: "Parts & purchasing", icon: "stock", items: available(partsItems) },
    { key: "finance", label: "Finance", icon: "billing", items: !loading && canUseFinancialControl && canViewMoney ? financeNavigationItems : [] },
    { key: "reporting", label: "Reporting & intelligence", icon: "reports", items: available(reportingItems) },
    { key: "administration", label: "Administration", icon: "administration", items: !loading ? available(visibleAdministrationItems) : [] },
  ];
  const platformItems: NavigationItem[] = !loading && ["super_admin", "platform_admin"].includes(userState.platformRole ?? "")
    ? [{ name: "Platform", href: "/platform", icon: "platform" }] : [];
  const fieldItems: NavigationItem[] = [...primaryItems, { name: "My Jobs", href: "/technician", icon: "jobs" }];
  // Common operational destinations are one click away; other links stay in departments.
  const directHrefs = ["/jobs", "/calendar", "/customers", "/machines", "/stock"];
  const directItems = directHrefs.flatMap(href => allSections.flatMap(s => s.items).filter(i => i.href === href));
  const directSet = new Set(directItems.map(i => i.href));
  const sections = allSections.map(s => ({ ...s, items: s.items.filter(i => !directSet.has(i.href)) })).filter(s => s.items.length);
  const allItems = fieldRole ? fieldItems : [...primaryItems, ...directItems, ...sections.flatMap(s => s.items), ...platformItems];
  const activeHref = bestNavigationHref(pathname, allItems.map(item => item.href));
  const activeSection = sections.find(s => s.items.some(i => i.href === activeHref))?.key ?? null;
  const [opened, setOpened] = useState<SectionKey | null>(null);
  const [manual, setManual] = useState(false);
  useEffect(() => { setManual(false); }, [pathname]);
  const openSection = manual ? opened : activeSection;
  const [query, setQuery] = useState("");
  const searchId = useId();
  const matches = query.trim() ? allItems.filter(i => `${i.name} ${i.href}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 16) : [];
  const navigate = () => { setQuery(""); onNavigate?.(); };

  const link = (item: NavigationItem) => <NavigationLink key={item.href} item={item}
    isActive={item.href === activeHref} onNavigate={navigate} compact={compact}/>;

  return (
    <nav aria-label="Workspace navigation" className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${compact ? "px-2 py-2" : "px-3 py-3"}`}>
      {!compact && <div className="mb-3">
        <label htmlFor={searchId} className="sr-only">Find a page</label>
        <input id={searchId} type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Find a page…" autoComplete="off"
          className="w-full rounded-lg border border-white/15 bg-white/8 px-3 py-2 text-sm text-white placeholder:text-white/55 focus:outline-none focus:ring-2 focus:ring-emerald-300/60"/>
      </div>}
      {query.trim() && !compact ? (
        <div className="space-y-1">{matches.length ? matches.map(link) : <p className="px-3 py-2 text-xs text-white/70">No matching pages</p>}</div>
      ) : <>
        <div className="space-y-0.5">{(fieldRole ? fieldItems : primaryItems).map(link)}</div>
        {!fieldRole && <>
          {directItems.length > 0 && <div className="mt-3 space-y-0.5 border-t border-white/10 pt-3">{directItems.map(link)}</div>}
          {sections.length > 0 && <div className="mt-3 space-y-0.5 border-t border-white/10 pt-3">
            {sections.map(section => <NavigationSection key={section.key} label={section.label} icon={section.icon}
              items={section.items} activeHref={activeHref} open={!compact && openSection === section.key}
              compact={compact} onToggle={() => {
                if (compact) { onExpand?.(); setOpened(section.key); setManual(true); return; }
                setOpened(openSection === section.key ? null : section.key); setManual(true);
              }} onNavigate={navigate}
              badge={section.key === "work" && openSection !== "work" && (enquiryCount ?? 0) > 0 ? String(enquiryCount) : undefined}/>)}
          </div>}
          {platformItems.length > 0 && <div className="mt-3 border-t border-white/10 pt-3">{platformItems.map(link)}</div>}
        </>}
      </>}
    </nav>
  );
}

function NavigationSection({
  label,
  icon,
  items,
  activeHref,
  compact,
  open,
  onToggle,
  onNavigate,
  badge,
}: {
  label: string;
  icon: NavigationItem["icon"];
  items: Array<NavigationItem | AdministrationItem>;
  activeHref: string | null;
  compact: boolean;
  open: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  badge?: string;
}) {
  const active = items.some((item) => item.href === activeHref);

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className={`flex min-h-10 w-full items-center rounded-lg py-2 text-left text-sm font-medium transition ${compact ? "justify-center px-1" : "justify-between px-3"} ${
          active ? "agricore-nav-item-active" : "agricore-nav-item"
        }`}
        aria-expanded={open}
        aria-label={label}
        title={compact ? label : undefined}
      >
        <span className="flex min-w-0 items-center gap-3">
          <SidebarIcon name={icon} className="h-5 w-5 shrink-0" />
          {!compact && <span className="truncate">{label}</span>}
          {badge && !compact ? (
            <span className="rounded-full border border-emerald-300/30 bg-emerald-300/15 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-100">
              {badge}
            </span>
          ) : null}
        </span>

        {!compact && <SidebarIcon
          name="chevron"
          className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />}
      </button>

      {open ? (
        <div className="mt-1 space-y-1 pl-3">
          {items.map((item) => (
            <NavigationLink
              key={item.href}
              item={item}
              isActive={item.href === activeHref}
              isChild
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NavigationLink({
  item,
  isActive,
  isChild = false,
  compact = false,
  onNavigate,
}: {
  item: NavigationItem | AdministrationItem;
  isActive: boolean;
  isChild?: boolean;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      title={compact ? item.name : undefined}
      aria-label={item.name}
      className={`flex min-h-10 items-center gap-3 rounded-lg py-2 text-sm font-medium transition ${
        compact ? "justify-center px-1" : isChild ? "px-3" : "px-3"
      } ${isActive ? "agricore-nav-item-active" : "agricore-nav-item"}`}
    >
      <SidebarIcon name={item.icon} className="h-5 w-5 shrink-0" />
      {!compact && <span className="min-w-0 flex-1 truncate">{item.name}</span>}
      {!compact && typeof item.enquiryCount === "number" && item.enquiryCount > 0 ? (
        <span aria-label={`${item.enquiryCount} new enquiries`} className="shrink-0 rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-slate-950">
          {item.enquiryCount > 99 ? "99+" : item.enquiryCount}
        </span>
      ) : null}
    </Link>
  );
}

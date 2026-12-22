"use client";

import { useEffect, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import AgriCoreMark from "@/Components/branding/agricore-mark";

import CompanySwitcher from "./company-switcher";
import BranchSwitcher from "./branch-switcher";
import NavigationMenu from "./navigation-menu";
import UserCard from "./user-card";
import type { UserNavigationState } from "./navigation-types";

type DesktopSidebarProps = {
  pathname: string;
  userState: UserNavigationState;
  loading: boolean;
  switchingCompany: boolean;
  companyError: string;
  switchingBranch: boolean;
  onSwitchCompany: (companyId: string) => Promise<void>;
  onSwitchBranch: (branchId: string) => Promise<void>;
};

export default function DesktopSidebar({
  pathname,
  userState,
  loading,
  switchingCompany,
  companyError,
  switchingBranch,
  onSwitchCompany,
  onSwitchBranch,
}: DesktopSidebarProps) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(window.localStorage.getItem("agricore:sidebar-compact") === "1"); } catch {}
  }, []);
  function changeLayout(value: boolean) {
    setCompact(value);
    try { window.localStorage.setItem("agricore:sidebar-compact", value ? "1" : "0"); } catch {}
  }

  return (
    <aside className={`agricore-sidebar ag-sidebar-v2 hidden h-dvh shrink-0 flex-col text-white lg:sticky lg:top-0 lg:flex ${compact ? "w-[72px]" : "w-[258px]"}`}>
      <div className={`shrink-0 border-b border-white/10 ${compact ? "p-2" : "px-4 py-4"}`}>
        <div className={`flex min-w-0 items-center gap-2 ${compact ? "flex-col" : ""}`}>
          <AgriCoreMark size={36} priority />
          {!compact && <span className="min-w-0 flex-1 text-lg font-semibold tracking-tight text-white">AgriCore</span>}
          <button type="button" onClick={() => changeLayout(!compact)}
            title={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!compact}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-300">
            {compact ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
          </button>
        </div>
        {!compact && <>
          <CompanySwitcher userState={userState} loading={loading} switchingCompany={switchingCompany}
            error={companyError} onSwitchCompany={onSwitchCompany}/>
          <BranchSwitcher userState={userState} loading={loading} switching={switchingBranch} onSwitchBranch={onSwitchBranch}/>
        </>}
      </div>
      <NavigationMenu pathname={pathname} userState={userState} loading={loading} compact={compact}
        onExpand={() => changeLayout(false)}/>
      <div className={`shrink-0 border-t border-white/10 ${compact ? "p-2" : "px-4 py-3"}`}>
        {compact ? (
          <button className="w-full rounded-lg px-1 py-3 text-xs font-semibold text-white/80 hover:bg-white/10" type="button"
            title="Company, account and sign out" onClick={() => changeLayout(false)}>Account</button>
        ) : <UserCard userState={userState} loading={loading}/>}
      </div>
    </aside>
  );
}

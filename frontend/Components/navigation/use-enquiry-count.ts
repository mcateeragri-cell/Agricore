"use client";
import { useEffect, useState } from "react";
import type { UserNavigationState } from "./navigation-types";
import { canViewWebsiteEnquiries } from "@/lib/website-enquiries/access";

export function useEnquiryCount(userState: UserNavigationState, loading: boolean, mobile = false) {
  const [viewportMatches, setViewportMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 64rem)");
    const sync = () => setViewportMatches(mobile ? !media.matches : media.matches);
    sync(); media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [mobile]);
  const companyId = userState.activeCompany?.id;
  const branchId = userState.activeBranchId ?? null;
  const allowed = !loading && !!companyId && !!userState.branchAccess &&
    userState.branchAccess.operationsScope !== "own_jobs" && canViewWebsiteEnquiries(userState);
  const key = allowed && viewportMatches ? JSON.stringify([companyId, branchId, userState.role, userState.platformRole, userState.branchAccess]) : "";
  const [value, setValue] = useState<{ key: string; count: number | null }>({ key: "", count: null });
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let controller: AbortController | undefined;
    async function refresh() {
      controller?.abort();
      controller = new AbortController();
      const requestController = controller;
      try {
        const response = await fetch("/api/website-enquiries/summary", { cache: "no-store", signal: requestController.signal });
        if (!response.ok) throw Error("Count unavailable");
        const data = await response.json();
        if (!cancelled && !requestController.signal.aborted && data.companyId === companyId && data.branchId === branchId &&
            Number.isSafeInteger(data.newCount) && data.newCount >= 0) {
          setValue({ key, count: data.newCount });
        } else if (!cancelled && !requestController.signal.aborted) setValue({ key, count: null });
      } catch { if (!cancelled && !requestController.signal.aborted) setValue({ key, count: null }); }
    }
    void refresh();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30000);
    const focus = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("focus", focus);
    window.addEventListener("agricore:enquiries-changed", focus);
    return () => {
      cancelled = true; controller?.abort(); window.clearInterval(timer);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("agricore:enquiries-changed", focus);
    };
  }, [key, companyId, branchId]);
  return { allowed, newCount: allowed && viewportMatches && value.key === key ? value.count : null };
}

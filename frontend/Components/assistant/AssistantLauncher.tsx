"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { UserNavigationState } from "../navigation/navigation-types";
import { canUseOfficeAssistant } from "./availability";

// Load chat, Markdown renderer and voice recording code only when requested.
const AssistantWidget = dynamic(() => import("./AssistantWidget"), {
  ssr: false,
  loading: () => <div role="status" className="fixed bottom-24 right-4 z-[100] rounded-xl bg-emerald-950 px-4 py-3 text-sm text-white lg:bottom-6">Opening office manager…</div>,
});

export default function AssistantLauncher({ userState, loading }: { userState: UserNavigationState; loading: boolean }) {
  const [started, setStarted] = useState(false);
  const available = !loading && canUseOfficeAssistant(userState);
  useEffect(() => {
    if (!available) return;
    const open = () => setStarted(true);
    window.addEventListener("agricore:open-assistant", open);
    return () => window.removeEventListener("agricore:open-assistant", open);
  }, [available]);
  if (!available) return null;
  if (started) return <AssistantWidget companyId={userState.activeCompany?.id} companyName={userState.activeCompany?.name} branchId={userState.activeBranchId} financeBranchId={userState.activeFinanceBranchId} scopeKey={`${userState.activeBranchId??"all"}:${userState.activeFinanceBranchId??"all"}`} initialOpen/>;
  return <button type="button" onClick={() => setStarted(true)} className="fixed bottom-24 right-4 z-[100] flex items-center gap-2 rounded-xl bg-emerald-950 px-4 py-3 text-sm font-semibold text-white shadow-lg lg:bottom-6 lg:right-6" aria-label="Open AI Office Manager">
    <Sparkles size={19}/> <span className="hidden sm:inline">Office Manager</span>
  </button>;
}

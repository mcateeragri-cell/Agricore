import { ArrowRight, CheckCircle2, Package, Pause, Play, Truck } from "lucide-react";
type QuickActionsProps={
  showTravelControls:boolean;travelling:boolean;arrived:boolean;working:boolean;completed:boolean;busy:boolean;hasRunningLabour:boolean;elapsedTime:string;partsCount:number|null;
  onStartTravel:()=>void;onArrive:()=>void;onToggleLabour:()=>void;onOpenParts:()=>void;onComplete:()=>void;
};
export default function QuickActions({showTravelControls,travelling,arrived,working,completed,busy,hasRunningLabour,elapsedTime,partsCount,onStartTravel,onArrive,onToggleLabour,onOpenParts,onComplete}:QuickActionsProps){
  const primary=completed?null:hasRunningLabour?{label:"Pause labour",icon:Pause,action:onToggleLabour,detail:elapsedTime}:showTravelControls&&travelling?{label:"Arrived on site",icon:CheckCircle2,action:onArrive,detail:"Record arrival"}:!showTravelControls||arrived||working?{label:working?"Resume labour":"Start labour",icon:Play,action:onToggleLabour,detail:"Start recording work time"}:{label:"Start travel",icon:Truck,action:onStartTravel,detail:"Begin outbound journey"};
  return <section className="mt-3 space-y-2">
    {primary&&<button type="button" disabled={busy} onClick={primary.action} className="flex min-h-16 w-full items-center gap-3 rounded-xl bg-emerald-700 px-4 py-3 text-left text-white disabled:opacity-45"><primary.icon size={24} className="shrink-0"/><span className="flex-1"><span className="block text-base font-bold">{primary.label}</span><span className="block text-xs text-emerald-100">{primary.detail}</span></span><ArrowRight size={18}/></button>}
    <div className="grid grid-cols-2 gap-2">
      <button onClick={onOpenParts} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"><Package size={17}/> Parts {partsCount===null?"":`(${partsCount})`}</button>
      <button onClick={onComplete} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-2 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900"><CheckCircle2 size={17}/> {completed?"Review":"Finish job"}</button>
    </div>
  </section>;
}

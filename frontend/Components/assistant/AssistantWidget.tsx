"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Sparkles, X, Send, Mic, Square, Plus, Maximize2, Minimize2 } from "lucide-react";
import OfficeOverview from "./OfficeOverview";

type Message = { role: string; content: string };
type Chat = { id: string; title: string; messages?: Message[] };
type Pending = { id: string; chatId?:string; preview: Record<string, unknown>; expiresAt:string };
type Props = { companyId?: string | null; companyName?:string; scopeKey?:string; branchId?:string|null; financeBranchId?:string|null; initialOpen?: boolean };
const button = "rounded-lg bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";

export default function AssistantWidget(props: Props) {
  return <AssistantSession key={`${props.companyId||"none"}:${props.scopeKey??""}`} {...props}/>;
}

function AssistantSession({ companyId, companyName, branchId=null, financeBranchId=null, initialOpen = false }: Props) {
  const scopeQuery=new URLSearchParams({branchId:branchId??"",financeBranchId:financeBranchId??""}).toString();
  const [open, setOpen] = useState(initialOpen);
  const [expanded, setExpanded] = useState(true);
  const [tab, setTab] = useState<"office" | "chat">("office");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState("");
  const [company, setCompany] = useState(companyName??"");
  const [writesEnabled,setWritesEnabled]=useState(false); const [now,setNow]=useState(Date.now()); const requestLock=useRef(false);
  const expired=!!pending&&(!Number.isFinite(Date.parse(pending.expiresAt))||Date.parse(pending.expiresAt)<=now);
  useEffect(()=>{if(!pending)return;const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer)},[pending]);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const launcher = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stream.current?.getTracks().forEach(t => t.stop()); };
  }, []);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("agricore:open-assistant", show);
    return () => window.removeEventListener("agricore:open-assistant", show);
  }, []);
  useEffect(() => {
    if (!open || !companyId || tab!=="chat") return;
    const controller = new AbortController();
    fetch(`/api/assistant?companyId=${encodeURIComponent(companyId)}&${scopeQuery}`, { cache: "no-store", signal: controller.signal })
      .then(async r => {
        const result = await r.json();
        if (!r.ok || result.companyId !== companyId || result.branchId!==branchId || result.financeBranchId!==financeBranchId) throw new Error(result.error || "Company changed. Reopen Assistant.");
        if (!controller.signal.aborted) { setChats(result.chats || []); setCompany(result.companyName || "");setWritesEnabled(result.writesEnabled===true); }
      })
      .catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => controller.abort();
  }, [open, chatId, companyId,tab,scopeQuery,branchId,financeBranchId]);
  useEffect(() => { if (tab === "chat") bottom.current?.scrollIntoView({ block: "nearest" }); }, [messages, pending, busy, tab]);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, companyId,branchId,financeBranchId }) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || "Request failed");
    return out;
  }
  async function send(text = input) {
    if (requestLock.current || busy || recording || (pending&&!expired) || !text.trim()) return;
    requestLock.current=true;if(expired)setPending(null);
    setTab("chat"); setBusy(true); setError(""); setInput("");
    setMessages(m => [...m, { role: "user", content: text }]);
    try {
      const r = await post({ message: text, chatId: chatId || null });
      setChatId(r.chatId); setWritesEnabled(r.writesEnabled===true);setNow(Date.now()); setMessages(m => [...m, { role: "assistant", content: r.answer }]); setPending(r.pending ?? null);
    } catch (e) { setError(String(e)); } finally { setBusy(false); requestLock.current=false; }
  }
  async function confirm() {
    if (!pending || busy || requestLock.current || expired || !writesEnabled) return;
    if(!window.confirm("Confirm the reviewed action? This changes business records."))return;
    requestLock.current=true;setBusy(true); setError("");
    try {
      const r = await post({ confirmId: pending.id, chatId });
      setMessages(m => [...m, { role: "assistant", content: r.answer }]);
    } catch (e) {
      setError(`${String(e)} Check the underlying record before retrying.`);
    } finally { setPending(null); setBusy(false);requestLock.current=false; }
  }
  async function cancel() {
    if (!pending || busy || requestLock.current || expired) return;
    requestLock.current=true;setBusy(true); setError("");
    try { await post({ cancelId: pending.id, chatId }); setPending(null); }
    catch (e) { setError(String(e)); } finally { setBusy(false);requestLock.current=false; }
  }
  async function loadChat(id: string,actionId?:string) {
    if (busy || recording || requestLock.current) return;
    requestLock.current=true;
    setBusy(true); setError(""); setTab("chat");setPending(null);setChatId("");setMessages([]);
    try {
      const r = await fetch(`/api/assistant?chatId=${encodeURIComponent(id)}&companyId=${encodeURIComponent(companyId ?? "")}&${scopeQuery}${actionId?`&actionId=${encodeURIComponent(actionId)}`:""}`, { cache: "no-store" });
      const result = await r.json();
      if (!r.ok || result.companyId !== companyId || result.branchId!==branchId || result.financeBranchId!==financeBranchId || !result.chats?.[0]) throw new Error(result.error || "Chat unavailable");
      setChatId(id); setMessages(result.chats[0].messages || []); setPending(result.pending ?? null);setWritesEnabled(result.writesEnabled===true);setNow(Date.now());
    } catch (e) { setError(String(e)); } finally { setBusy(false);requestLock.current=false; }
  }
  async function voice() {
    if (recording) { recorder.current?.stop(); return; }
    if (busy || requestLock.current || (pending&&!expired)) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { s.getTracks().forEach(t => t.stop()); return; }
      stream.current = s;
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find(x => MediaRecorder.isTypeSupported(x));
      if (!mime) throw new Error("Recording format unsupported");
      const r = new MediaRecorder(s, { mimeType: mime });
      recorder.current = r;
      const chunks: Blob[] = [];
      r.ondataavailable = e => chunks.push(e.data);
      r.onstop = async () => {
        s.getTracks().forEach(t => t.stop());
        if (!mounted.current) return;
        setRecording(false); setBusy(true);
        try {
          const blob = new Blob(chunks, { type: mime });
          if (blob.size > 5500000) throw new Error("Recording too long");
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let str = ""; for (const b of bytes) str += String.fromCharCode(b);
          const out = await post({ audio: btoa(str), mime });
          setInput(out.transcript || "");
        } catch (e) { setError(String(e)); } finally { setBusy(false); }
      };
      r.start(); setRecording(true);
    } catch (e) { stream.current?.getTracks().forEach(t => t.stop()); setError(String(e)); }
  }
  if (!companyId || (process.env.NODE_ENV !== "development" && process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED !== "true")) return null;

  if (!open) return <button ref={launcher} type="button" className="fixed bottom-24 right-4 z-[100] flex items-center gap-2 rounded-xl bg-emerald-950 px-4 py-3 text-sm font-semibold text-white shadow-lg lg:bottom-6 lg:right-6" onClick={() => setOpen(true)} aria-label="Open AI Office Manager"><Sparkles size={19}/><span className="hidden sm:inline">Office Manager</span></button>;
  return (
    <section aria-label="AI Office Manager" className={`fixed bottom-24 right-3 z-[100] flex h-[720px] max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-soft)] bg-[var(--surface-raised)] text-[var(--text-primary)] shadow-2xl lg:bottom-5 lg:right-5 lg:max-h-[calc(100dvh-2.5rem)] ${expanded ? "w-[860px]" : "w-[480px]"}`}>
      <header className="flex shrink-0 items-center gap-3 bg-emerald-950 p-4 text-white">
        <Sparkles size={22}/><div className="min-w-0 flex-1"><h2 className="text-base font-semibold">AI Office Manager</h2><p className="truncate text-xs text-emerald-100/80">{company || "AgriCore"}</p></div>
        <button type="button" className="hidden rounded-lg p-2 hover:bg-white/10 sm:block" aria-label={expanded ? "Reduce panel" : "Expand panel"} onClick={() => setExpanded(v => !v)}>{expanded ? <Minimize2 size={18}/> : <Maximize2 size={18}/>}</button>
        <button type="button" className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-40" aria-label="Close Office Manager" disabled={recording} onClick={() => setOpen(false)}><X size={20}/></button>
      </header>
      <nav aria-label="Assistant workspace" className="flex gap-1 border-b border-[var(--border-soft)] p-2">
        {(["office", "chat"] as const).map(v => <button key={v} type="button" disabled={recording || busy} onClick={() => setTab(v)} aria-pressed={tab === v} className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40 ${tab === v ? "bg-[var(--surface-strong)] text-[var(--text-primary)]" : "text-[var(--text-muted)]"}`}>{v === "office" ? "Office work & approvals" : "Ask assistant"}</button>)}
      </nav>
      {error && <div role="alert" className="mx-3 mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">{error}</div>}
      {tab === "office" ? <div className="min-h-0 flex-1 overflow-y-auto">
        <OfficeOverview companyId={companyId} branchId={branchId} financeBranchId={financeBranchId} onReviewChat={(id,actionId) => void loadChat(id,actionId)} onAsk={prompt=>{setChatId("");setMessages([]);setPending(null);setInput(prompt);setTab("chat");}} onNavigate={()=>{if(!recording)setOpen(false);}}/>
      </div> : <>
        <div className="flex gap-2 border-b border-[var(--border-soft)] p-3">
          <button type="button" className={button} aria-label="New conversation" disabled={busy || recording} onClick={() => { setChatId(""); setMessages([]); setPending(null);setError(""); }}><Plus size={17}/></button>
          <select aria-label="Conversation" className="min-w-0 flex-1 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-muted)] px-2 text-sm" value={chatId} disabled={busy || recording} onChange={e => { if (e.target.value) void loadChat(e.target.value); else { setChatId(""); setMessages([]); setPending(null);setError(""); } }}>
            <option value="">New conversation</option>{chats.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {!messages.length && <div className="space-y-2">
            <p className="font-semibold">What would you like me to prepare?</p>
            {[
              ["Business briefing", "Give me a business briefing including outstanding invoices and potentially unbilled completed jobs."],
              ["Review overdue payments", "Which customers have overdue invoices? Show me the recorded balances."],
              ["Prepare a job or invoice", "Help me prepare a job or a draft labour invoice. Ask me for any missing details."]
            ].map(([label, prompt]) => <button key={label} type="button" disabled={busy || recording} className="block w-full rounded-xl border border-[var(--border-soft)] p-3 text-left text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-40" onClick={() => void send(prompt)}>{label}</button>)}
          </div>}
          {messages.map((m,i) => <div key={i} className={m.role === "user" ? "ml-8 whitespace-pre-wrap rounded-xl bg-emerald-950 p-3 text-sm text-white" : "mr-3 overflow-x-auto break-words rounded-xl bg-[var(--surface-muted)] p-3 text-sm [&_p]:mb-2 [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_table]:w-full [&_td]:border [&_th]:border [&_td]:p-1 [&_th]:p-1"}>
            {m.role === "user" ? m.content : <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={["p","strong","em","ul","ol","li","h1","h2","h3","code","pre","blockquote","table","thead","tbody","tr","th","td"]} unwrapDisallowed>{m.content}</ReactMarkdown>}
          </div>)}
          {pending && <div className="rounded-xl border border-emerald-500/40 p-3">
            <ActionPreview preview={pending.preview}/>
            <p className="mb-3 text-xs text-[var(--text-muted)]">{expired?"Approval expired. Prepare a new request if needed.":`Approval expires at ${new Date(pending.expiresAt).toLocaleTimeString("en-GB")}. Confirm only after checking the details.`} {!writesEnabled&&"Business record writes are disabled."}</p>
            <div className="flex gap-2"><button type="button" className={button} disabled={busy||expired||!writesEnabled} onClick={() => void confirm()}>Confirm action</button><button type="button" className="rounded-lg border border-[var(--border-soft)] px-3 py-2 text-sm" disabled={busy||expired} onClick={() => void cancel()}>Cancel</button></div>
          </div>}
          {busy && <p role="status" className="text-sm text-[var(--text-muted)]">Assistant is working…</p>}
          <div ref={bottom}/>
        </div>
        <form className="flex items-end gap-2 border-t border-[var(--border-soft)] p-3" onSubmit={e => { e.preventDefault(); void send(); }}>
          <textarea className="min-w-0 flex-1 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-muted)] p-2 text-sm" rows={2} maxLength={4000} value={input} onChange={e => setInput(e.target.value)} aria-label="Message Office Manager" placeholder={recording ? "Recording…" : "Ask your office manager…"}/>
          <button type="button" className={button} disabled={busy || (!!pending&&!expired)} aria-label={recording ? "Stop recording" : "Record voice"} onClick={() => void voice()}>{recording ? <Square size={18}/> : <Mic size={18}/>}</button>
          <button className={button} disabled={busy || recording || (!!pending&&!expired) || !input.trim()} aria-label="Send"><Send size={18}/></button>
        </form>
      </>}
    </section>
  );
}

function ActionPreview({preview:p}:{preview:Record<string,unknown>}){
 const kind=String(p.kind); const names:Record<string,string>={invoice:'Review draft invoice',quote:'Review draft quote',customer:'Review new customer',machine:'Review new machine',job:'Review new job',rate:'Review labour rate',timesheet:'Review timesheet'};
 const money=(n:number)=>{try{return typeof p.currencyCode==='string'?new Intl.NumberFormat('en-GB',{style:'currency',currency:p.currencyCode}).format(n):'Currency unavailable';}catch{return 'Currency unavailable';}};
 const hours=Number(p.hours),rate=Number(p.rate),vat=Number(p.vat);const net=Math.round(hours*rate*100)/100;const tax=Math.round(net*vat)/100;
 const fields=[['Customer',p.customerName],['Name',p.name],['Machine',p.machineName],['Make',p.make],['Model',p.model],['Description',p.description],['Work date',p.date],['Hours',p.hours],['Hourly rate',typeof p.rate==='number'?money(rate):null],['Operational depot',p.branchName],['Finance depot',p.financeBranchName]];
 return <div className="space-y-3 mb-3"><h3 className="font-bold text-lg">{names[kind]||'Review action'}</h3><dl className="space-y-1">{fields.filter(([,v])=>v!==null&&v!==undefined&&v!=='').map(([label,value])=><div key={String(label)} className="flex justify-between gap-3"><dt className="text-[var(--text-muted)]">{String(label)}</dt><dd className="text-right font-medium break-words min-w-0">{String(value)}</dd></div>)}</dl>{['invoice','quote'].includes(kind)&&Number.isFinite(net)&&Number.isFinite(tax)&&<div className="border-t pt-2 space-y-1"><div className="flex justify-between"><span>Subtotal</span><span>{money(net)}</span></div><div className="flex justify-between"><span>Tax ({vat}%)</span><span>{money(tax)}</span></div><div className="flex justify-between font-bold text-lg"><span>Estimated total</span><span>{money(net+tax)}</span></div><p className="text-xs text-[var(--text-muted)]">Saved as a draft, not sent. Final totals follow AgriCore's invoice rules.</p></div>}</div>;
}

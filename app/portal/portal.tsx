"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUpRight, LoaderCircle, Plus, RefreshCw, Settings2 } from "lucide-react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import WorkspaceNav from "@/components/workspace-nav";
import { leaveIfLocked } from "@/lib/subscription";
import NoticeToast from "@/components/notice-toast";
import NoActiveWorkspace from "./no-active-workspace";
import { signInPath } from "@/lib/auth-paths";
import type { BrandedWorkspace } from "@/lib/brand";
import type { SiteNavigation } from "@/lib/site-domains";
import { leadStatuses, type Lead } from "@/lib/operations-shared";

type Client=BrandedWorkspace&{active:number;tracking_enabled:number;whatsapp_enabled:number;calling_enabled:number;subscribed:number};
type Directory={owner:boolean;clients:Client[];error?:string};
type MutationResult={error?:string;ok?:boolean;intakeKey:string;clientId:string};
type Data={client:Client;owner:boolean;role:string;leads:Lead[];page:number;hasMore:boolean;totals:{total:number;new:number;won:number;overdue:number;responded:number;average_response_minutes:number|null};members:{id:string;email:string;active:number;claimed:number}[];connections:{whatsapp:boolean}};
const dt=(n:number|null)=>n?new Date(n).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"Not recorded";
const minutes=(n:number|null)=>n===null?"—":n<60?`${Math.round(n)} min`:`${(n/60).toFixed(1)} hr`;
function Field({label,children}:{label:string;children:ReactNode}){return <label className="op-field"><span>{label}</span>{children}</label>}
function Blank({title,children}:{title:string;children:ReactNode}){return <Empty className="op-empty"><EmptyHeader><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{children}</EmptyDescription></EmptyHeader></Empty>}
function Stat({label,value,due=false}:{label:string;value:ReactNode;due?:boolean}){return <div className={due?"ws-due":undefined}><dt>{label}</dt><dd>{value}</dd></div>}
function duration(ms:number){
 const mins=Math.max(1,Math.round(ms/60000));
 if(mins<60)return `${mins} min`;
 return mins<2880?`${Math.round(mins/60)} hr`:`${Math.round(mins/1440)} days`;
}
function summary({new:fresh,overdue}:Data["totals"]){
 const parts=[fresh?`${fresh} new ${fresh===1?"lead":"leads"} to answer`:"",overdue?`${overdue} ${overdue===1?"follow-up":"follow-ups"} overdue`:""].filter(Boolean);
 return parts.length?`${parts.join(" and ")}.`:"You’re all caught up.";
}

export default function Portal({navigation,initialClient="",workspaces}:{navigation:SiteNavigation;initialClient?:string;workspaces:BrandedWorkspace[]}){
 const [clients,setClients]=useState<Client[]>([]),[owner,setOwner]=useState(false),[selected,setSelected]=useState(""),[data,setData]=useState<Data|null>(null),[page,setPage]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[modal,setModal]=useState<"lead"|"settings"|null>(null),[lead,setLead]=useState<Lead|null>(null),[intakeKey,setIntakeKey]=useState(""),[callConsent,setCallConsent]=useState(false),[consent,setConsent]=useState(false),[responseRecorded,setResponseRecorded]=useState(false),[optOut,setOptOut]=useState(false),[leadStatus,setLeadStatus]=useState("new"),[sendConfirmed,setSendConfirmed]=useState(false);
 const [noWorkspace,setNoWorkspace]=useState(false),[loadedAt,setLoadedAt]=useState(0);
 const noticeShown=useCallback(()=>setNotice(""),[]);
 const sequence=useRef(0),requestId=useRef("");
 const load=useCallback(async()=>{
  const seq=++sequence.current;setLoading(true);
  try{
   const res=await fetch(`/api/operations${selected?`?client=${selected}&page=${page}`:""}`,{cache:"no-store"});const json=await res.json() as Data & Directory;
   if(sequence.current!==seq)return;
   if(res.status===401){
    window.location.replace(signInPath(window.location.pathname+window.location.search));
    return;
   }
   if(selected&&(res.status===403||res.status===404)){
    setData(null);setClients([]);setSelected("");setPage(0);setError("");setModal(null);setIntakeKey("");
    return;
   }
   if(leaveIfLocked(res,selected))return;
   if(!res.ok)throw new Error(json.error||"Unable to load workspace.");
   setError("");
   if(selected){setData(json);setLoadedAt(Date.now());setOwner(json.owner);}else{
    setClients(json.clients);setOwner(json.owner);
    const preferred=json.clients.find(c=>c.id===initialClient)||json.clients[0];
    setNoWorkspace(!preferred);
    if(preferred)setSelected(preferred.id);else setData(null);
   }
  }catch(e){if(sequence.current===seq){setData(null);setError(e instanceof Error?e.message:"Unable to load workspace.");}}
  finally{if(sequence.current===seq)setLoading(false);}
 },[selected,page,initialClient]);
 useEffect(()=>{void load();return()=>{sequence.current++;}},[load]);
 async function act(payload:Record<string,unknown>,success="Saved."){
  if(busy||(!owner&&data?.role==="viewer"))return null;setBusy(true);setError("");setNotice("");
  try{const res=await fetch("/api/operations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...(selected?{client:selected}:{}),...payload}),signal:AbortSignal.timeout(70000)});const json=await res.json() as MutationResult;if(!res.ok)throw new Error(json.error||"Unable to save.");setNotice(success);await load();return json;}
  catch(e){setError(e instanceof Error?e.message:"Unable to save. Please try again.");return null;}
  finally{setBusy(false);}
 }
 function openLead(item:Lead|null){setLead(item);setConsent(false);setCallConsent(false);setResponseRecorded(false);setOptOut(false);setSendConfirmed(false);setLeadStatus(item?.status||"new");requestId.current=crypto.randomUUID();setModal("lead");}
 async function submitLead(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const f=new FormData(e.currentTarget);
  const res=lead?await act({action:"updateLead",id:lead.id,status:leadStatus,followUpAt:f.get("followUp")?new Date(String(f.get("followUp"))).getTime():null,responded:responseRecorded,optOut}):await act({action:"addLead",lead:{externalRef:requestId.current,name:f.get("name"),email:f.get("email"),phone:f.get("phone"),brief:f.get("brief"),consentEvidence:consent?f.get("evidence"):"",consentAt:consent?new Date(String(f.get("consentAt"))).getTime():null,callConsentAt:callConsent?new Date(String(f.get("callConsentAt"))).getTime():null,callConsentEvidence:callConsent?f.get("callEvidence"):""}},"Lead captured.");
  if(res)setModal(null);
 }
 const canOperate = owner || data?.role === "admin" || data?.role === "operator";
 const workspace=clients.find(c=>c.id===selected);
 if(noWorkspace)return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined}/>;
 return <main className="op-page shell">
  <WorkspaceNav active="operations" owner={owner} {...navigation} clientId={selected || undefined} brand={workspace ?? workspaces.find(c=>c.id===initialClient) ?? workspaces[0]} tracking={!!workspace?.tracking_enabled} whatsapp={!!workspace?.whatsapp_enabled} calling={!!workspace?.calling_enabled} subscribed={!workspace||!!workspace.subscribed}/>
  <header className="ws-header" id="workspace-content" tabIndex={-1}>
   <div>
    <h1>Enquiry inbox</h1>
    <p>{data ? summary(data.totals) : "Leads and follow-ups for your business."}</p>
   </div>
   {clients.length>0&&<div className="ws-actions">
    <Select value={selected} disabled={busy} onValueChange={value=>{setData(null);setSelected(value);setPage(0);setIntakeKey("");setNotice("");setError("")}}>
     <SelectTrigger aria-label="Client workspace"><SelectValue placeholder="Select workspace"/></SelectTrigger>
     <SelectContent>{clients.map(c=><SelectItem value={c.id} key={c.id}>{c.name}</SelectItem>)}</SelectContent>
    </Select>
    <button className="button button-outline ws-icon-button" aria-label="Refresh leads" title="Refresh leads" disabled={loading||busy} onClick={()=>{setError("");void load()}}><RefreshCw size={17} aria-hidden="true"/></button>
    {owner&&<button className="button button-outline" onClick={()=>setModal("settings")}><Settings2 size={17} aria-hidden="true"/>Access &amp; setup</button>}
    <button className="button button-primary" disabled={!data||!canOperate} onClick={()=>openLead(null)}><Plus size={17} aria-hidden="true"/>Add lead</button>
   </div>}
  </header>
  {error&&<div role="alert" className="op-error">{error}<button onClick={()=>{setError("");void load()}}>Try again</button></div>}
  <NoticeToast notice={notice} onShown={noticeShown} theme="dark"/>
  {loading&&!data?<div className="op-loading"><Skeleton className="h-28 w-full"/><Skeleton className="h-72 w-full"/></div>:!data?<Blank title={clients.length?"Select a workspace":"Your workspace starts here."}>{owner?"Create a workspace in the Admin dashboard to get started.":"Ask the studio owner to grant access to your sign-in email."}</Blank>:<>
   <dl className="ws-stats">
    <Stat label="New leads" value={data.totals.new}/>
    <Stat label="Follow-ups due" value={data.totals.overdue} due={data.totals.overdue>0}/>
    <Stat label="Won" value={data.totals.won}/>
    <Stat label="All leads" value={data.totals.total}/>
    <Stat label="Average first response" value={minutes(data.totals.average_response_minutes)}/>
   </dl>
   <section className="ws-panel" aria-label="Leads">
    {!data.leads.length?<Blank title="No leads yet">Add your first lead, or connect your website so new enquiries arrive here.</Blank>:<table className="ws-table" role="table">
     <thead role="rowgroup"><tr role="row">{["Contact","Enquiry","Status","Next follow-up","First response","Action"].map(name=><th key={name} role="columnheader" scope="col">{name}</th>)}</tr></thead>
     <tbody role="rowgroup">{data.leads.map(l=>{
      const late=l.follow_up_at&&l.follow_up_at<loadedAt&&!["won","lost"].includes(l.status);
      return <tr key={l.id} role="row">
       <td role="cell"><strong>{l.name}</strong><small>{l.email||l.phone}</small></td>
       <td role="cell">{l.brief?<span className="ws-brief">{l.brief}</span>:<span className="ws-quiet">No details given</span>}</td>
       <td role="cell"><span className={`ws-status ws-status-${l.status}`}>{l.status}</span></td>
       <td role="cell" data-label="Follow-up">{l.follow_up_at?<><span className={late?"ws-late":undefined}>{late?`Overdue by ${duration(loadedAt-l.follow_up_at)}`:dt(l.follow_up_at)}</span>{late&&<small>{dt(l.follow_up_at)}</small>}</>:<span className="ws-quiet">Not scheduled</span>}</td>
       <td role="cell" data-label="Response">{l.first_response_at?<span>{duration(l.first_response_at-l.created_at)}</span>:l.status==="new"?<span className="ws-late">Waiting {duration(loadedAt-l.created_at)}</span>:<span className="ws-quiet">Not recorded</span>}</td>
       <td role="cell"><button className="ws-open" disabled={!canOperate} aria-label={`Open ${l.name}`} onClick={()=>openLead(l)}>Open</button></td>
      </tr>;
     })}</tbody>
    </table>}
    {(page>0||data.hasMore)&&<div className="op-pagination"><button className="button button-outline" disabled={!page||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}</span><button className="button button-outline" disabled={!data.hasMore||loading} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
   </section>
  </>}
  <WorkspaceDialog open={modal!==null} onOpenChange={v=>{if(!v&&!busy){setModal(null);setIntakeKey("")}}} className="op-dialog"><DialogHeader><DialogTitle>{modal==="settings"?"Access & setup":lead?lead.name:"Add a lead"}</DialogTitle><DialogDescription>{modal==="settings"?"Manage client members and your website’s secure intake.":lead?"Record the next action and actual human response.":"Capture the contact details and the work they need help with."}</DialogDescription></DialogHeader>
  {error&&<p className="op-error" role="alert">{error}</p>}
  {modal==="lead"&&<form onSubmit={submitLead} key={lead?.id||requestId.current}>{lead?<>
    <p>{lead.email}{lead.phone&&` · ${lead.phone}`}</p><p className="op-brief">{lead.brief||"No project brief supplied."}</p><Field label="Lead status"><Select value={leadStatus} onValueChange={setLeadStatus}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{leadStatuses.map(s=><SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></Field><Field label="Next follow-up (your local time)"><Input type="datetime-local" name="followUp" defaultValue={lead.follow_up_at?new Date(lead.follow_up_at-new Date(lead.follow_up_at).getTimezoneOffset()*60000).toISOString().slice(0,16):""}/></Field>
    <label className="op-check"><Checkbox checked={responseRecorded} disabled={!!lead.first_response_at} onCheckedChange={v=>setResponseRecorded(v===true)}/><span>{lead.first_response_at?`First response recorded ${dt(lead.first_response_at)}`:"I have just sent the first human response"}</span></label><a className="button button-outline" href={`mailto:${lead.email}`}>Open email app <ArrowUpRight size={16}/></a><p className="op-note">Opening email does not send a message or record a response.</p><label className="op-check"><Checkbox checked={!!lead.opted_out_at||optOut} disabled={!!lead.opted_out_at} onCheckedChange={v=>setOptOut(v===true)}/><span>Contact has opted out of WhatsApp</span></label><button className="button button-primary" disabled={busy}>Save lead changes</button>
    {owner&&<div className="op-send"><h3>WhatsApp follow-up</h3><p className="op-note">{lead.consent_at?`Opt-in recorded ${dt(lead.consent_at)}: ${lead.consent_evidence}`:"No WhatsApp opt-in is recorded."}</p><label className="op-check"><Checkbox checked={sendConfirmed} onCheckedChange={v=>setSendConfirmed(v===true)}/><span>I checked the opt-in and want to queue the configured approved template.</span></label><button type="button" className="button button-outline" disabled={busy||!sendConfirmed||!lead.consent_at||optOut||!!lead.opted_out_at||!data?.connections.whatsapp} onClick={()=>act({action:"sendWhatsApp",id:lead.id,confirm:true},"WhatsApp template queued. It will be sent on the next scheduled run.")}>Queue WhatsApp template</button></div>}
   </>:<><div className="op-two-col"><Field label="Full name"><Input name="name" required minLength={2} maxLength={100}/></Field><Field label="Email (optional with phone)"><Input name="email" type="email" maxLength={254}/></Field></div><Field label="Phone (optional, with country code)"><Input name="phone" type="tel" placeholder="+1 415 555 0132" maxLength={25}/></Field><Field label="Project brief"><Textarea name="brief" rows={3} maxLength={3000}/></Field><label className="op-check"><Checkbox checked={consent} onCheckedChange={v=>setConsent(v===true)}/><span>I have evidence of this contact’s opt-in for WhatsApp communication from this business.</span></label>{consent&&<><Field label="Consent received at (local time)"><Input name="consentAt" type="datetime-local" required/></Field><Field label="Consent source / evidence reference"><Textarea name="evidence" required minLength={10} maxLength={1000} placeholder="For example: form submission reference and the exact consent wording shown."/></Field></>}<label className="op-check"><Checkbox checked={callConsent} onCheckedChange={v=>setCallConsent(v===true)}/><span>I have explicit permission for an AI-assisted follow-up call and stored call notes.</span></label>{callConsent&&<><Field label="AI-call consent received at"><Input name="callConsentAt" type="datetime-local" required/></Field><Field label="AI-call permission source and exact wording"><Textarea name="callEvidence" required minLength={15} maxLength={1500}/></Field></>}<button className="button button-primary" disabled={busy}>Save lead</button></>}</form>}
  {modal==="settings"&&owner&&<><h3>Client members</h3>{data?.members.map(m=><div className="op-member" key={m.id}><div><strong>{m.email}</strong><small>{m.active?m.claimed?"Active":"Awaiting first sign-in":"Revoked"}</small></div>{m.active===1&&<button className="text-button" disabled={busy} onClick={()=>act({action:"revokeMember",id:m.id},"Member access revoked.")}>Revoke</button>}</div>)}<form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;const f=new FormData(form);if(await act({action:"addMember",email:f.get("email"),role:"admin"},"Member access granted. Share the portal link after configuring Site access."))form.reset();}}><Field label="Grant access to sign-in email"><Input name="email" type="email" required/></Field><button className="button button-outline" disabled={busy}>Grant access</button></form><div className="op-divider"/><h3>Website intake</h3><p className="op-note">Use a server-side integration to capture leads in this workspace. Keep its key private.</p><code className="op-code">/api/intake/{selected}</code>{intakeKey?<><p className="op-note">Copy this key now. It will not be shown again.</p><textarea aria-label="New intake key" className="op-secret" readOnly value={intakeKey}/></>:<button className="button button-outline" disabled={busy} onClick={async()=>{const r=await act({action:"rotateKey"},"Intake key rotated. Update your website’s server integration.");if(r)setIntakeKey(r.intakeKey)}}>Rotate intake key</button>}<p className="op-note">Rotating the key immediately revokes the previous key. Provider credentials and the recurring runner are configured by the studio operator on the server.</p></>}
  </WorkspaceDialog>
  {busy&&<div className="op-saving" role="status"><LoaderCircle className="spin" size={18}/>Saving changes…</div>}
 </main>;
}

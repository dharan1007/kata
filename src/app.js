import {renderApiReference, maskSensitiveOutput, refreshMcpExample} from './api-reference.js';
import {landing, mountBook} from './landing.js';
import {installInstructions,instructionButton} from './instructions.js';
import {createWebMcpRegistry} from './webmcp.js';
import {installWorkflowStudio} from './workflow-studio.js';
import {createWorkspacePersistence} from './workspace-store.js';
import {applyCommand} from '../lib/shared/workspace-commands.js';
import {validateResearchGraph,runLocalResearchGraph} from '../lib/shared/research-graph.js';
import {OPENALEX_WORK_TYPES} from '../lib/shared/openalex-work-types.js';
import {assertResearchFilterProvenance,researchFilters,researchSearchParams} from '../lib/shared/research-filters.js';
const STORAGE='kata.v3.local';
const routes=[['Dashboard','/dashboard'],['Research','/research'],['Automations','/automations'],['Teach','/teach'],['Tools','/tools'],['Developers','/developers'],['Activity','/activity'],['Learn','/learn'],['Settings','/settings']];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=v=>structuredClone(v);const now=()=>new Date().toISOString();
const emptyWorkspace=()=>({version:1,knownWorks:{},savedWorks:{},runs:{},activity:[]});
function defaultState(){return{workspace:emptyWorkspace(),results:[],searchMeta:null,automations:[],programs:[],activity:[],demos:{A:[],B:[]},recording:null,lastQuery:'web agents'};}
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
function validRecordMap(value){return record(value)&&Object.entries(value).every(([id,item])=>id.length>0&&id.length<=128&&record(item));}
function validDemoCommand(command,{redactedNotes=false}={}){
  if(!record(command)||!record(command.args)||typeof command.args.workId!=='string'||!command.args.workId.trim()||command.args.workId.length>128)return false;
  if(!['SAVE_WORK','SET_PRIORITY','ADD_TAG','SET_NOTE'].includes(command.kind))return false;
  if(command.kind==='SET_PRIORITY'&&!['low','medium','high'].includes(command.args.priority))return false;
  if(command.kind==='ADD_TAG'&&(typeof command.args.tag!=='string'||!command.args.tag.trim()||command.args.tag.length>80))return false;
  if(command.kind==='SET_NOTE'&&(typeof command.args.note!=='string'||command.args.note.length>4000||(redactedNotes&&command.args.note!=='')))return false;
  return true;
}
function validSavedSearches(value){
  return Array.isArray(value)&&value.length<=64&&value.every(entries=>Array.isArray(entries)&&entries.length<=64&&entries.every(pair=>
    Array.isArray(pair)&&pair.length===2&&typeof pair[0]==='string'&&pair[0].length<=64&&typeof pair[1]==='string'&&pair[1].length<=500));
}
function validProgram(program){
  if(!record(program)||typeof program.name!=='string'||!program.name.trim()||program.name.length>128||!record(program.inputSchema)||!record(program.inputSchema.properties))return false;
  if(program.irVersion===2){try{validateResearchGraph(program);return true;}catch{return false;}}
  return program.irVersion===undefined&&Array.isArray(program.steps)&&program.steps.length>0&&program.steps.length<=32&&
    program.steps.every(s=>['SAVE_WORK','SET_PRIORITY','ADD_TAG','SET_NOTE'].includes(s?.kind)&&record(s.args));
}
function validState(x){
  const w=x?.workspace;
  if(!record(x)||!record(w)||w.version!==1||!validRecordMap(w.knownWorks)||!validRecordMap(w.savedWorks)||!validRecordMap(w.runs)||
    !Array.isArray(w.activity)||!w.activity.every(record)||!Array.isArray(x.results)||!x.results.every(record)||
    !Array.isArray(x.automations)||!x.automations.every(a=>record(a)&&typeof a.name==='string'&&typeof a.trigger==='string')||
    !Array.isArray(x.programs)||!x.programs.every(validProgram)||
    !Array.isArray(x.activity)||!x.activity.every(record)||!record(x.demos)||!Array.isArray(x.demos.A)||!Array.isArray(x.demos.B)||
    ![...x.demos.A,...x.demos.B].every(command=>validDemoCommand(command))||
    (x.teachingExamples!==undefined&&(!Array.isArray(x.teachingExamples)||x.teachingExamples.length>64||!x.teachingExamples.every(demo=>Array.isArray(demo)&&demo.length>0&&demo.length<=32&&demo.every(command=>validDemoCommand(command,{redactedNotes:true})))) )||
    (x.savedSearches!==undefined&&!validSavedSearches(x.savedSearches))||
    (x.recording!=null&&!['A','B'].includes(x.recording))||(x.lastQuery!=null&&typeof x.lastQuery!=='string'))return false;
  if(x.recordingPaused!=null&&typeof x.recordingPaused!=='boolean')return false;
  if(x.folders!==undefined){
    if(!record(x.folders)||Object.keys(x.folders).length>200)return false;
    for(const [id,folder] of Object.entries(x.folders)){
      if(!/^[0-9a-f-]{36}$/.test(id)||!record(folder)||typeof folder.name!=='string'||!folder.name.trim()||folder.name.length>80||typeof folder.parent!=='string')return false;
      const seen=new Set([id]);
      for(let parent=folder.parent;parent;parent=x.folders[parent]?.parent){
        if(!Object.hasOwn(x.folders,parent)||seen.has(parent))return false;
        seen.add(parent);
      }
    }
  }
  if(x.programs.some(p=>p.browserApproved!==undefined&&typeof p.browserApproved!=='boolean'))return false;
  if(x.lastBatch!==undefined&&(!Array.isArray(x.lastBatch)||x.lastBatch.some(row=>!record(row)||typeof row.id!=='string'||!Array.isArray(row.tags)||!Array.isArray(row.after)||
    row.tags.length>32||row.tags.some(tag=>typeof tag!=='string'||tag.length>80))))return false;
  if(Object.values(w.savedWorks).some(p=>!Array.isArray(p.tags??[])||!Array.isArray(p.authors??[])))return false;
  if(x.searchMeta==null)return true;
  const {source='openalex',filters,limit}=x.searchMeta;
  if(!record(x.searchMeta)||(filters!=null&&!record(filters)))return false;
  if(limit!=null&&(!Number.isInteger(limit)||limit<1||limit>25))return false;
  try{
    researchFilters(source,{yearRange:filters?.publicationYear,workTypes:filters?.workTypes});
    return true;
  }catch{return false;}
}
const MAX_WORKSPACE_BACKUP_BYTES=10*1024*1024;
export function parseWorkspaceBackup(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).byteLength>MAX_WORKSPACE_BACKUP_BYTES)throw new Error('INVALID_WORKSPACE_BACKUP');
  let saved;
  try{saved=JSON.parse(text);}catch{throw new Error('INVALID_WORKSPACE_BACKUP');}
  if(!validState(saved))throw new Error('INVALID_WORKSPACE_BACKUP');
  if(saved.programs.some(p=>p.irVersion!==2&&p.steps.some(step=>step.kind==='SET_NOTE')))throw new Error('INVALID_WORKSPACE_BACKUP');
  for(const p of saved.programs)p.browserApproved=false;
  const {knownWorks,savedWorks}=saved.workspace;
  for(const [id,paper] of Object.entries(knownWorks)){
    if(paper.id!==id||typeof paper.title!=='string'||!paper.title.trim()||
      (paper.authors!=null&&!Array.isArray(paper.authors))||(paper.sources!=null&&!Array.isArray(paper.sources)))throw new Error('INVALID_WORKSPACE_BACKUP');
  }
  for(const [id,item] of Object.entries(savedWorks)){
    if((item.folder&&!Object.hasOwn(saved.folders??{},item.folder))||!Object.hasOwn(knownWorks,id)||item.id!==id||!Array.isArray(item.tags)||item.tags.length>32||
      !item.tags.every(t=>typeof t==='string'&&t.trim()&&t.length<=80)||typeof item.note!=='string'||item.note.length>4000||
      !['low','medium','high'].includes(item.priority))throw new Error('INVALID_WORKSPACE_BACKUP');
  }
  if(saved.automations.some(a=>!Array.isArray(a.actions)||!a.actions.length||a.actions.length>32||
    !['MANUAL','AFTER_SEARCH','WORKSPACE_OPEN'].includes(a.trigger)||typeof a.id!=='string'||!record(a.filters)||
    a.actions.some(c=>!['SAVE_WORK','ADD_TAG','SET_PRIORITY'].includes(c?.kind))))throw new Error('INVALID_WORKSPACE_BACKUP');
  if(saved.results.some(p=>!Object.hasOwn(knownWorks,p.id)||!Array.isArray(p.authors??[])||!Array.isArray(p.sources??[])||
    (p.sources??[]).some(r=>!record(r))||typeof p.title!=='string')||new Set(saved.programs.map(p=>p.name)).size!==saved.programs.length)
    throw new Error('INVALID_WORKSPACE_BACKUP');
  // A backup carries definitions. Loaded jobs need an explicit new activation.
  saved.automations=saved.automations.map(a=>({...a,enabled:false,status:'paused'}));
  saved.recording=null;
  saved.recordingPaused=false;
  return {...defaultState(),...saved};
}
export function loadState(storage){
  let raw;
  try{raw=(storage??globalThis.localStorage).getItem(STORAGE);}
  catch{return{state:defaultState(),recoveryRaw:null,readUnavailable:true};}
  if(raw===null)return{state:defaultState(),recoveryRaw:null};
  try{
    const saved=JSON.parse(raw);
    if(validState(saved))return{state:{...defaultState(),...saved},recoveryRaw:null};
  }catch{/* Keep unreadable JSON available for recovery export. */}
  return{state:defaultState(),recoveryRaw:raw};
}
export function persistState(state,storage,recoveryRaw=null,readUnavailable=false){if(readUnavailable||recoveryRaw!==null)return false;try{(storage??globalThis.localStorage).setItem(STORAGE,JSON.stringify(state));return true;}catch{return false;}}
export function resetWorkspace(confirmed,storage){if(!confirmed)return false;try{(storage??globalThis.localStorage).removeItem(STORAGE);return true;}catch{return false;}}
function safeLink(value){try{const u=new URL(value);return u.protocol==='https:'||u.protocol==='http:'?u.href:null;}catch{return null;}}
function human(code,details){if(code==='AUTOMATION_PAUSED')return 'Review and enable the automation first.';if(code==='ENABLE_PAGING')return 'Enable page browsing to use advanced filters.';if(code==='PRIVATE_RECORDING')return 'This recording contains a private note. Use Review examples to omit the text or record it again.';if(code==='AUTOMATION_FAILED')return 'An automation failed. Review its steps before trying again.';if(code==='UPSTREAM_RATE_LIMITED'&&Number.isSafeInteger(details?.retryAfterSeconds)&&details.retryAfterSeconds>=0)return`Research source rate limit reached. Wait about ${details.retryAfterSeconds} seconds before searching again.`;return({SEARCH_IN_PROGRESS:'A search is running. Wait for it to finish or cancel it on the Research page.',SEARCH_CANCELLED:'Search cancelled. Your previous results are still available.',EMPTY_LIBRARY:'Save a publication before exporting.',INCOMPLETE_LIBRARY:'A saved publication is missing its title. Export your workspace in Settings to recover the original data.',WORKSPACE_CONFLICT:'This workspace changed in another tab. Export unsaved edits before reloading.',WORKSPACE_SAVE_FAILED:'Your changes could not be saved. Export the workspace from Settings before closing this tab.',WORKSPACE_RESTORE_FAILED:'The backup could not be restored because the current workspace changed or browser storage is unavailable.',WORKSPACE_BUSY:'Another workspace operation is still being completed. Wait and try again.',PRIVATE_NOTE_TEACHING_BLOCKED:'Private note steps cannot be sent with this legacy teaching form. Remove the step and use the reviewed workflow studio for parameterized note input.',INVALID_WORKSPACE_BACKUP:'Choose a valid KATA JSON workspace backup under 10 MiB.',INVALID_ARGUMENTS:'Check the fields and try again.',INVALID_QUERY:'Enter a search query.',INVALID_YEAR_RANGE:'Enter valid inclusive start and end publication years.',INVALID_WORK_TYPES:'Choose valid OpenAlex work types.',WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED:'Work-type filtering currently supports OpenAlex only. Choose OpenAlex or clear the selected types.',YEAR_FILTER_PROVIDER_UNSUPPORTED:'Publication-year filtering currently supports OpenAlex only. Choose OpenAlex or clear the year range.',SEARCH_FILTER_PROVENANCE_MISMATCH:'The search server did not confirm the selected OpenAlex filters. Update the server and try again.',UPSTREAM_TIMEOUT:'Research source timed out. Retry the search.',UPSTREAM_RATE_LIMITED:'Research source rate limit reached. Wait for the indicated reset before searching again.',UPSTREAM_UNAVAILABLE:'Research source is temporarily unavailable.',STALE_PREVIEW:'This automation changed after preview. Preview it again before running.',UNKNOWN_WORK:'That work is not loaded anymore.',WORK_NOT_SAVED:'Save the work before changing it.',DEMO_STRUCTURE_MISMATCH:'The two demonstrations use different action structures.',TOOL_DEPTH_EXCEEDED:'Nested tool execution exceeded KATA’s safety limit.',WORKSPACE_RESET_FAILED:'KATA could not clear saved browser data. Check storage access and try again.',AUTOMATION_NOT_FOUND:'This automation is no longer available. Refresh and try again.',TOOL_NOT_FOUND:'This tool is no longer available. Refresh and try again.',DUPLICATE_TOOL_NAME:'Choose a different name for this tool.',INVALID_JSON:'Check the request JSON and try again.'}[code]??'Unexpected error. Try again.');}
async function request(path,{method='GET',body,signal}={}){signal?.throwIfAborted();const r=await fetch(path,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal});let data;try{data=await r.json();}catch(error){if(signal?.aborted)throw signal.reason??error;throw new Error(`HTTP_${r.status}`);}signal?.throwIfAborted();if(!r.ok||data.ok===false){const e=new Error(data?.error?.code??`HTTP_${r.status}`);e.details=data?.error?.details;throw e;}return data;}


// Each field occupies exactly one RIS line, even for multiline provider text.
function citationField(value){
  if(typeof value!=='string' && typeof value!=='number')return '';
  return String(value).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/gu,' ').trim();
}
function savedCitations(workspace){
  return Object.keys(workspace.savedWorks).map(id=>{
    const saved=workspace.savedWorks[id];
    const record=workspace.knownWorks[id]??saved?.work??saved;
    const title=citationField(record?.title);
    const year=citationField(record?.year??record?.publicationYear);
    const doi=citationField(record?.doi).replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i,'');
    const authors=Array.isArray(record?.authors)?record.authors:[];
    return {
      title,
      year:/^\d{4}$/.test(year)?year:'',
      doi:/^10\.\d{4,9}\/\S+$/i.test(doi)?doi:'',
      authors:authors.map(author=>citationField(typeof author==='string'?author:author?.display_name??author?.name)).filter(Boolean)
    };
  });
}
export function savedWorksRis(workspace){
  const papers=savedCitations(workspace);
  if(!papers.length)throw new Error('EMPTY_LIBRARY');
  if(papers.some(p=>!p.title))throw new Error('INCOMPLETE_LIBRARY');
  const lines=[];
  for(const paper of papers){
    // A merged work need not be a journal article. Avoid guessing its type.
    lines.push('TY  - GEN','TI  - '+paper.title);
    for(const author of paper.authors)lines.push('AU  - '+author);
    if(paper.year)lines.push('PY  - '+paper.year);
    if(paper.doi)lines.push('DO  - '+paper.doi);
    lines.push('ER  - ','');
  }
  return lines.join('\r\n')+'\r\n';
}
function libraryPanel(workspace){
  const papers=savedCitations(workspace);
  if(!papers.length)return '';
  const incomplete=papers.some(p=>!p.title);
  const rows=papers.slice(0,100).map(p=>'<li>'+esc(p.title||'Missing publication metadata')+
    (p.year?' ('+esc(p.year)+')':'')+(p.doi?' &middot; DOI '+esc(p.doi):'')+'</li>').join('');
  return '<details class="section" data-kata-library><summary>Saved papers ('+papers.length+')</summary>'+
    '<p>Export titles, available authors, years and DOIs to a reference manager. Private notes and tags stay in KATA.</p>'+
    (incomplete?'<div class="callout warn" role="alert">A saved title is missing. Export your workspace from Settings for recovery before editing these records.</div>':
    '<button type="button" data-kata-ris>Export citations (.ris)</button>')+
    (papers.length>100?'<p>First 100 titles shown. Export includes all papers.</p>':'')+'<ol>'+rows+'</ol></details>';
}
function downloadCitations(workspace){
  const file=new Blob([savedWorksRis(workspace)],{type:'application/x-research-info-systems;charset=utf-8'});
  const url=URL.createObjectURL(file);
  const link=document.createElement('a');
  link.download='kata-saved-papers.ris';
  link.href=url;
  try{document.body.append(link);link.click();}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}

export function createApp(root,{storageBackend}={}){
  let disposeBook=()=>{};
  if(!root)throw new Error('APP_ROOT_MISSING');
  let storageConflict=false;
  let persistenceUnavailable=false;
  const workspacePersistence=createWorkspacePersistence({backend:storageBackend,
    onConflict(){storageConflict=true;render();},
    onError(error){if(error.message!=='WORKSPACE_CONFLICT'){persistenceUnavailable=true;render();}}
  });
  let pendingResearch=null;
  function syncResearchControls(){
    const form=root.querySelector?.('form[data-form="search"]');
    if(form?.querySelector && form.setAttribute){
      const busy=Boolean(pendingResearch);
      form.setAttribute('aria-busy',String(busy));
      const submit=form.querySelector('button[type="submit"],button:not([type]),input[type="submit"]');
      if(submit){
        if(busy && !submit.disabled){submit.dataset.kataBusy='true';submit.disabled=true;}
        if(!busy && submit.dataset?.kataBusy){delete submit.dataset.kataBusy;submit.disabled=false;}
      }
      const status=root.querySelector('[data-kata-progress]');
      if(busy && !status)form.insertAdjacentHTML?.('afterend',
        `<div class="callout" data-kata-progress><span role="status">Searching publications...</span>${pendingResearch?.controller?'<button type="button" data-kata-cancel>Cancel search</button>':'<span>Cancel through the calling client.</span>'}</div>`);
      if(!busy && status){
        const restore=status.contains(document.activeElement);
        status.remove();
        if(restore)submit?.focus();
      }
    }
    if(storageConflict && !root.querySelector?.('[data-kata-conflict]')){
      const target=root.querySelector?.('main')??root;
      target.insertAdjacentHTML?.('afterbegin',
        '<div class="callout warn" role="alert" data-kata-conflict><b>Workspace changed in another tab</b><span>This tab cannot overwrite the newer copy. Export any unsaved edits in Settings, then reload to open the latest workspace.</span></div>');
    }
  }

  let {state,recoveryRaw,readUnavailable=false}=loadState(workspacePersistence.adapter),route=location.pathname,health=null,webmcp={supported:false,active:[],error:null},developerTools=[],developerToolName='';let apiReference=null,apiReferenceStarted=false,apiReferenceError=null,showSensitiveOutput=false,showApiSearchSecrets=false,apiSearchOutput='',developerArgs='{}';let automationDraft=null,automationPreview=null,developerOutput='Select a KATA tool and enter its arguments as JSON.',resetConfirmation=null,restorePreview=null,restoreError=null;let importAttempt=0,restoreBase=null;let searchDraft=null,researchError=null,disposed=false,workspaceTransaction=false;
  const persist=({transactionCommit=false,signal,allowRecoveryOverwrite=false}={})=>{
    if(workspaceTransaction&&!transactionCommit)return Promise.resolve(false);
    const write=workspacePersistence.save(state,{recoveryPending:recoveryRaw!==null,readUnavailable,allowRecoveryOverwrite,signal});
    return write.then(ok=>{persistenceUnavailable=!ok;if(!ok)render();return ok;});
  };
  const activity=(message,source='human',type='info',meta={},save=true)=>{state.activity.unshift({message,source,type,meta,at:now()});state.activity=state.activity.slice(0,100);if(save&&!workspaceTransaction)return persist();};
  const summary=()=>({knownWorks:Object.keys(state.workspace.knownWorks).length,savedWorks:Object.keys(state.workspace.savedWorks).length,automations:state.automations.length,learnedTools:state.programs.map(p=>p.name),recording:state.recording});
  function workspaceForServer(workspace){
    const copy=clone(workspace);
    for(const saved of Object.values(copy.savedWorks))if(record(saved)&&Object.hasOwn(saved,'note'))saved.note='';
    return copy;
  }
  function restorePrivateNotes(next,previous){
    for(const [id,saved] of Object.entries(previous.savedWorks)){
      if(record(saved)&&Object.hasOwn(saved,'note')&&record(next.savedWorks[id]))next.savedWorks[id].note=saved.note;
    }
    return next;
  }
  async function invoke(name,args,{signal}={}){const data=await request('/api/invoke',{method:'POST',body:{name,arguments:args},signal});signal?.throwIfAborted();return data.result;}
  async function apply(command,source='human'){
    if(workspaceTransaction)throw new Error('WORKSPACE_BUSY');
    const nextWorkspace=applyCommand(state.workspace,command);
    state.workspace=nextWorkspace;
    if(source==='human'&&state.recording&&!state.recordingPaused&&state.demos[state.recording].length>=32){
      state.recordingPaused=true;
      activity('Recording paused after 32 steps. This change was applied without recording it.','human','command',{},false);
    }else if(source==='human'&&state.recording&&!state.recordingPaused&&command.kind!=='SET_NOTE'){
      state.demos[state.recording].push(clone(command));
      activity(`${command.kind} recorded in Demo ${state.recording}.`,'human','command',{command},false);
    }else if(command.kind==='SET_NOTE')activity('Private note updated. Note text stays in this browser and is not added to a teaching demo.','human','command',{kind:'SET_NOTE'},false);
    else activity(`${command.kind} completed.`,source,'command',{command},false);
    if(!await persist())throw new Error('WORKSPACE_SAVE_FAILED');
    render();return{workspace:state.workspace,command};
  }
  async function search(query=state.lastQuery,limit=8,source='human',{signal,provider='openalex',yearRange,workTypes=[],browse=null}={}){
    signal?.throwIfAborted();
    if(pendingResearch)throw new Error('SEARCH_IN_PROGRESS');
    const caller=signal;
    const controller=caller?null:new AbortController();
    signal=caller??controller.signal;
    pendingResearch={controller,abort:()=>controller?.abort()};
    try{
      syncResearchControls();
      signal?.throwIfAborted();
      const params=researchSearchParams(query,limit,provider,{yearRange,workTypes});
      if(browse){
        params.set('page','browse');
        for(const [k,v] of Object.entries(browse))if(v)params.set(k,v);
      }
      const data=await request('/api/search?'+params.toString(),{signal});
      signal?.throwIfAborted();
      assertResearchFilterProvenance(data.meta,provider,{yearRange,workTypes});
      if(workspaceTransaction)throw new Error('WORKSPACE_BUSY');
      if(browse?.next&&(!data.meta.paging||state.searchMeta?.paging?.identity!==data.meta.paging.identity))throw new Error('STALE_PREVIEW');
      const before=state;
      state=clone(state);
      workspaceTransaction=true;
      try{
        researchError=null;
        searchDraft=null;
        state.lastQuery=query;
        state.searchMeta={...data.meta,limit};
        if(browse?.next){
          const all=new Map(state.results.map(w=>[w.id,w]));
          const priorSize=all.size;
          for(const w of data.works)all.set(w.id,w);
          if(all.size===priorSize||all.size>=500)state.searchMeta.paging.next=null;
          state.results=[...all.values()].slice(0,500);
        }else state.results=data.works;
        for(const work of data.works)Object.defineProperty(state.workspace.knownWorks,work.id,{value:work,configurable:true,writable:true,enumerable:true});
        const sourceLabel=data.meta.source==='both'?'OpenAlex and Crossref':data.meta.source==='crossref'?'Crossref':'OpenAlex';
        const filterLabel=yearRange?' with publication years '+yearRange.from+'–'+yearRange.to:'';
        activity('Loaded '+data.works.length+' live '+sourceLabel+' works for “'+query+'”'+filterLabel+'.',source,'search',{providers:data.meta.providers??null,filters:data.meta.filters??null});
        if(!data.meta.partial&&!browse?.next)await runTrigger('AFTER_SEARCH',data.works,{signal});
        signal?.throwIfAborted();
        if(!await persist({transactionCommit:true,signal}))throw new Error('WORKSPACE_SAVE_FAILED');
        workspaceTransaction=false;
        render();
        return data;
      }catch(error){
        state=before;workspaceTransaction=false;render();
        throw error;
      }
    }catch(error){
      if(controller?.signal.aborted&&!caller?.aborted)throw new Error('SEARCH_CANCELLED');
      throw error;
    }finally{
      pendingResearch=null;
      syncResearchControls();
    }
  }
  function candidates(){return state.results.length?state.results:Object.values(state.workspace.knownWorks);}
  async function previewAutomation(automation,works=candidates(),{signal}={}){return invoke('kata_preview_automation',{workspace:workspaceForServer(state.workspace),works,automation},{signal});}
  async function runAutomation(id,source='human',works=candidates(),{signal,transaction=false}={}){
    if(workspaceTransaction&&!transaction)throw new Error('WORKSPACE_BUSY');
    signal?.throwIfAborted();
    const stored=state.automations.find(a=>a.id===id);
    if(!stored)throw new Error('AUTOMATION_NOT_FOUND');
    if(stored.enabled===false)throw new Error('AUTOMATION_PAUSED');
    const original=state.workspace;
    const p=await previewAutomation(stored,works,{signal});
    signal?.throwIfAborted();
    if(original!==state.workspace||!state.automations.includes(stored)||stored.enabled===false||(!transaction&&workspaceTransaction))throw new Error('STALE_PREVIEW');
    const out=await invoke('kata_run_automation',{workspace:workspaceForServer(original),works,automation:stored,previewFingerprint:p.preview.fingerprint},{signal});
    signal?.throwIfAborted();
    if(original!==state.workspace||!state.automations.includes(stored)||stored.enabled===false||(!transaction&&workspaceTransaction))throw new Error('STALE_PREVIEW');
    if(out.receipt.status==='failed')throw new Error('AUTOMATION_FAILED');
    const beforeActivity=state.activity.slice();
    state.workspace=restorePrivateNotes(out.workspace,original);
    activity(`${stored.name}: ${out.receipt.status}, ${out.receipt.processed??0} processed.`,source,'automation',out.receipt,false);
    if(!transaction){
      workspaceTransaction=true;
      try{
        if(!await persist({signal,transactionCommit:true}))throw new Error('WORKSPACE_SAVE_FAILED');
      }catch(error){
        if(signal?.aborted){state.workspace=original;state.activity=beforeActivity;}
        throw error;
      }finally{workspaceTransaction=false;render();}
    }
    render();
    return out.receipt;
  }
  async function runTrigger(trigger,works,{signal}={}){signal?.throwIfAborted();for(const a of state.automations.filter(x=>x.enabled&&x.trigger===trigger)){try{await runAutomation(a.id,'automation',works,{signal,transaction:workspaceTransaction});}catch(error){if(signal?.aborted)throw signal.reason??error;if(workspaceTransaction)throw error;activity(`${a.name}: ${human(error.message)}`,'automation','error',{code:error.message});}}signal?.throwIfAborted();render();}
  async function executeProgram(name,input,source='human',{signal}={}){
    if(workspaceTransaction)throw new Error('WORKSPACE_BUSY');
    signal?.throwIfAborted();
    const p=state.programs.find(x=>x.name===name);
    if(!p||p.browserApproved===false)throw new Error('TOOL_NOT_FOUND');
    const original=state.workspace;
    if(p.irVersion===undefined&&p.steps.some(s=>s.kind==='SET_NOTE'))throw new Error('PRIVATE_RECORDING');
    const data=p.irVersion===2?runLocalResearchGraph(p,input,original):
      await request('/api/execute',{method:'POST',body:{workspace:workspaceForServer(original),program:p,input},signal});
    signal?.throwIfAborted();
    if(original!==state.workspace||!state.programs.includes(p)||workspaceTransaction)throw new Error('STALE_PREVIEW');
    const prior=state.activity.slice();
    state.workspace=p.irVersion===2?data.workspace:restorePrivateNotes(data.workspace,original);
    activity(name+' executed '+data.completed+' semantic action(s).',source,'tool',{},false);
    workspaceTransaction=true;
    try{
      if(!await persist({signal,transactionCommit:true}))throw new Error('WORKSPACE_SAVE_FAILED');
    }catch(error){
      if(signal?.aborted){state.workspace=original;state.activity=prior;}
      throw error;
    }finally{workspaceTransaction=false;render();}
    return{completed:data.completed,workspaceSummary:summary()};
  }
  async function refreshDeveloperTools(){try{const data=await request('/api/capabilities');developerTools=data.capabilities.tools;developerToolName=developerTools[0]?.name??'';updateStatus();}catch(error){developerTools=[];developerOutput=JSON.stringify({ok:false,error:'CAPABILITIES_UNAVAILABLE',details:error.message},null,2);updateStatus();}}
  function apiReferencePage(){
    if(apiReference)return renderApiReference(apiReference,esc);
    if(apiReferenceError)return `<section id="api-reference" class="section api-reference" role="alert"><h2>API reference could not be loaded</h2><p>${esc(apiReferenceError)}</p><button type="button" data-retry-api-reference>Retry</button></section>`;
    return '<section id="api-reference" class="section api-reference" aria-live="polite"><h2>API reference</h2><p>Loading the endpoint descriptions…</p></section>';
  }
  async function loadApiReference(){
    if(apiReferenceStarted)return;
    apiReferenceStarted=true;apiReferenceError=null;
    try{apiReference=await request('/api/openapi');}
    catch(error){apiReferenceError=human(error.message,error.details);}
    if(!disposed&&route==='/developers'){
      const section=root.querySelector('#api-reference');
      if(section){section.outerHTML=apiReferencePage();refreshMcpExample(root);}
      else render();
    }
  }
  const registry=createWebMcpRegistry({getWorkspace:()=>state.workspace,setWorkspace:x=>{if(workspaceTransaction)throw new Error('WORKSPACE_BUSY');state.workspace=x;persist();render();},search,summary,listAutomations:()=>clone(state.automations),runAutomation,listPrograms:()=>clone(state.programs.filter(p=>p.browserApproved!==false)),executeProgram},s=>{webmcp=s;if(!disposed)updateStatus();});
  const disposeWorkflowStudio=installWorkflowStudio(root,{getState:()=>state,persist,render,refresh:()=>registry.refresh(),busy:()=>workspaceTransaction});
  const disposeInstructions=installInstructions(root,{navigate,busy:()=>workspaceTransaction,getState:()=>state});
  function navigate(path){showSensitiveOutput=false;showApiSearchSecrets=false;history.pushState({},'',path);route=path;window.scrollTo({top:0,behavior:'auto'});render();
    const title=root.querySelector?.('.page h1, .silk h1');
    if(title?.focus){title.tabIndex=-1;title.focus({preventScroll:true});}
  }
  const nav=()=>`<aside class="rail"><a class="brand" data-nav href="/"><span>K</span><div><strong>KATA</strong><small>RESEARCH AUTOMATION</small></div></a><nav>${routes.map(([n,p],i)=>`<a data-nav href="${p}" class="${route===p?'active':''}"><em>${String(i+1).padStart(2,'0')}</em>${n}</a>`).join('')}</nav><div class="rail-status"><span><i class="${health?.ok?'ok':''}"></i>API ${health?.ok?'online':'checking'}</span><span><i class="${webmcp.supported&&!webmcp.error?'ok':''}"></i>WebMCP ${webmcp.supported?(webmcp.error?'error':'live'):'compat'}</span></div></aside>`;
  const head=(k,t,d,a='')=>`<header class="page-head"><div><p class="eyebrow">${esc(k)}</p><h1>${esc(t)}</h1><p>${esc(d)}</p></div>${a?`<div class="head-actions">${a}</div>`:''}</header>`;
  function dashboard(){const s=summary();const recent=Object.values(state.workspace.savedWorks).sort((a,b)=>String(b.savedAt).localeCompare(String(a.savedAt))).slice(0,5);
    const recentList=recent.map(w=>'<li>'+esc(w.title)+'</li>').join('');
    const routines=state.programs.slice(-5).reverse().map(p=>'<li>'+esc(p.name)+'</li>').join('');
    return`<section class="page">${head('COMMAND CENTER','KATA workspace','Find a paper, record a routine and review each change before applying it to another paper.')}<section class="section"><h2>${recent.length?'Recently saved papers':'Start your library'}</h2>${recent.length?'<ol>'+recentList+'</ol>':'<p>Search by title or DOI. Your chosen providers receive the query. Saved papers and personal notes stay in this browser.</p>'}<a href="/research#library">Open library</a>${routines?'<h3>Recent workflows</h3><ul>'+routines+'</ul><a href="/teach">Review workflows</a>':''}</section><div class="goal-grid"><button data-go="/research"><strong>Research with live data</strong><span>Find papers in OpenAlex or Crossref and save them here.</span></button><button data-go="/automations"><strong>Automate triage</strong><span>Preview exact matches before enabling actions.</span></button><button data-go="/teach"><strong>Teach a tool</strong><span>Show KATA how to save, tag and prioritize two papers.</span></button><button data-go="/developers"><strong>Connect an agent</strong><span>HTTP, MCP, WebMCP, OpenAI and Anthropic schemas.</span></button></div><div class="metrics"><article><strong>${s.knownWorks}</strong><span>known works</span></article><article><strong>${s.savedWorks}</strong><span>saved</span></article><article><strong>${s.automations}</strong><span>automations</span></article><article><strong>${s.learnedTools.length}</strong><span>learned tools</span></article></div>${state.recording?`<div class="callout warn"><b>Recording Demo ${state.recording}</b><span>Research actions are being captured as semantic commands.</span><button data-stop-recording>Stop recording</button></div>`:''}<section class="section"><div class="section-bar"><h2>System status</h2></div><div class="status-grid"><article><span>HTTP API</span><b>${health?.ok?'Online':'Checking'}</b></article><article><span>WebMCP</span><b>${webmcp.supported?(webmcp.error?'Registration error':`${webmcp.active.length} tools live`):'Browser compatibility mode'}</b></article><article><span>Research source</span><b>OpenAlex and Crossref</b></article><article><span>Execution boundary</span><b>Browser-owned workspace</b></article></div></section></section>`;}
  function searchStatus(){
    if(researchError)return`<div class="callout warn" role="alert"><b>Search not completed</b><span>${esc(researchError)}</span></div>`;
    const providers=state.searchMeta?.providers;if(!state.searchMeta?.partial||!providers)return'';
    const unavailable=Object.entries(providers).filter(([,status])=>status.status==='unavailable');if(!unavailable.length)return'';
    const details=unavailable.map(([name,status])=>`${name==='openalex'?'OpenAlex':'Crossref'}: ${human(status.code,status.details)}`).join(' ');
    return`<div class="callout warn" role="status"><b>Partial results</b><span>${esc(details)} AFTER_SEARCH automations were not run.</span></div>`;
  }
  function appliedSearchFilters(){
    const range=state.searchMeta?.filters?.publicationYear;
    const workTypes=state.searchMeta?.filters?.workTypes??[];
    if(!range&&!workTypes.length)return '';
    const applied=[];
    if(range)applied.push('OpenAlex publication years '+esc(range.from)+'–'+esc(range.to)+' inclusive');
    if(workTypes.length)applied.push('OpenAlex work types '+workTypes.map(type=>esc(type)).join(', '));
    return '<div class="callout" role="status"><b>Applied filters</b><span>'+applied.join(' · ')+'</span></div>';
  }
  function readSearchForm(form){
    const data=new FormData(form);
    return {
      query:String(data.get('query')??''),provider:String(data.get('source')||'openalex'),
      limit:Number(data.get('limit')||8),workTypes:data.getAll('workType').map(String),
      from:String(data.get('fromYear')??'').trim(),to:String(data.get('toYear')??'').trim()
    };
  }
  function research(){
    const meta=state.searchMeta,range=meta?.filters?.publicationYear;
    const form=searchDraft??{query:state.lastQuery,provider:meta?.source??'openalex',
      limit:meta?.limit??8,from:range?.from,to:range?.to,workTypes:meta?.filters?.workTypes??[]};
    const selectedTypes=new Set(form.workTypes);
    const facet=meta?.paging?.facet??{};
    const pageOptions=`<details class="search-field"><summary>Browse pages and use OpenAlex IDs</summary>
      <p>Use a text query with a single source. Crossref uses its cursor. OpenAlex uses numbered pages up to 10,000 records. Only the first page triggers automations. KATA displays up to 500 works at once.</p>
      <label><input type="checkbox" name="browse" value="yes" ${meta?.paging?'checked':''}> Enable page browsing</label>
      <label>OpenAlex author ID<input name="author" value="${esc(facet.author)}" pattern="A[1-9][0-9]{0,18}"></label>
      <label>OpenAlex institution ID<input name="institution" value="${esc(facet.institution)}" pattern="I[1-9][0-9]{0,18}"></label>
      <label>OpenAlex venue ID<input name="venue" value="${esc(facet.venue)}" pattern="S[1-9][0-9]{0,18}"></label>
      <label>OpenAlex access<select name="access"><option value="">All</option><option value="open" ${facet.access==='open'?'selected':''}>Open</option><option value="closed" ${facet.access==='closed'?'selected':''}>Closed</option></select></label>
      </details>`;
    const workTypeOptions=OPENALEX_WORK_TYPES.map(type=>'<option value="'+esc(type)+'"'+(selectedTypes.has(type)?' selected':'')+'>'+esc(type.replaceAll('-',' '))+'</option>').join('');
    const sourceOptions=[['openalex','OpenAlex'],['crossref','Crossref'],['both','OpenAlex and Crossref']]
      .map(([id,name])=>'<option value="'+id+'"'+(form.provider===id?' selected':'')+'>'+name+'</option>').join('');
    const limits=[8,15,25];
    if(Number.isInteger(form.limit)&&form.limit>=1&&form.limit<=25&&!limits.includes(form.limit))limits.unshift(form.limit);
    const limitOptions=limits.map(value=>'<option'+(form.limit===value?' selected':'')+'>'+value+'</option>').join('');
    const empty=meta?'<h3>No matching works</h3><p>Try a wider year range, fewer filters or different search terms.</p>':'<h3>Search the literature</h3><p>Enter your research question and select a source to begin.</p>';
    return `<section class="page">${head('LIVE CONNECTOR','Research','Find publications in OpenAlex or Crossref and save them to this browser.')}<form data-form="search" class="search"><label class="search-field">Research source<select id="research-source" name="source">${sourceOptions}</select></label>
      <label class="search-field">Search terms<input id="research-query" name="query" value="${esc(form.query)}" maxlength="240" required></label>
      <label class="search-field">Maximum results per source<select id="research-limit" name="limit">${limitOptions}</select></label><div class="search-field year-filter" role="group" aria-labelledby="publication-year-label"><span id="publication-year-label">Publication year range (OpenAlex only)</span><div class="year-range"><label>From year<input id="research-year-from" name="fromYear" type="number" min="1" max="9999" step="1" inputmode="numeric" value="${esc(form.from??'')}"></label><label>Through year<input id="research-year-to" name="toYear" type="number" min="1" max="9999" step="1" inputmode="numeric" value="${esc(form.to??'')}"></label></div></div><label class="search-field type-filter">OpenAlex work types <small id="work-type-help">Optional; choose one or more types. This filter works with the OpenAlex source only. Some newer types may return few or no works.</small><select id="research-work-types" name="workType" multiple size="6" aria-describedby="work-type-help">${workTypeOptions}</select></label>${pageOptions}<button class="primary">Search</button></form>${libraryPanel(state.workspace)}
      ${searchStatus()}${appliedSearchFilters()}${state.recording?`<div class="record-banner"><b>Recording Demo ${state.recording}</b><span>Save, prioritize or tag a work; KATA records the semantic action, not the click.</span><button type="button" data-stop-recording>Finish demo</button></div>`:''}${meta?.paging?.next?'<button type="button" data-next-research>Load next page of '+esc(state.lastQuery)+'</button>':meta?.paging?.atLimit?'<p>End of supported OpenAlex numbered pages. Narrow your search to continue.</p>':''}<div class="research-layout"><section><div class="section-bar"><h2>${researchError&&meta?'Previous results':'Results'}</h2><span>${state.results.length}</span></div>${state.results.length?`<div class="work-list">${state.results.map(workCard).join('')}</div>`:`<div class="empty">${empty}</div>`}</section><aside><div class="section-bar"><h2>Workspace</h2><span>${Object.keys(state.workspace.savedWorks).length}</span></div><div class="saved-list">${Object.values(state.workspace.savedWorks).length?Object.values(state.workspace.savedWorks).map(savedCard).join(''):`<div class="empty compact"><p>Saved works appear here.</p></div>`}</div></aside></div></section>`;
  }
  function workCard(w){
    const saved=Object.hasOwn(state.workspace.savedWorks,w.id),link=safeLink(w.url);
    const authors=Array.isArray(w.authors)?w.authors:[];
    const firstAuthors=esc(authors.slice(0,8).join(', ')||'Authors unavailable');
    const remainingAuthors=authors.length>8?`<details><summary>${authors.length-8} more authors</summary><p>${esc(authors.slice(8).join(', '))}</p></details>`:'';
    const truncation=w.openAlexAuthorsTruncated===true?'<p>OpenAlex returned only the first 100 authorships.</p>':'';
    const sourceDetails=Array.isArray(w.sources)&&w.sources.length
      ? '<details><summary>Source records ('+w.sources.length+')</summary><ul>'+w.sources.map(item=>{
        const fields=[['Observed by KATA',item.observedAt],['Updated by OpenAlex',item.updatedAt],['Indexed by Crossref',item.indexedAt],['Deposited with Crossref',item.depositedAt],['Crossref index version',item.indexVersion]];
        const dates=fields.filter(([,value])=>value).map(([label,value])=>'<div>'+label+': '+esc(value)+'</div>').join('');
        return '<li>'+esc(item.provider)+': '+esc(item.id)+dates+'</li>';
      }).join('')+'</ul></details>'
      : '';
    return`<article class="work"><div class="work-meta"><span>${esc(w.year??'—')}</span>${w.workType?`<span>${esc(w.workType)}</span>`:''}<span>${esc(w.citations??0)} citations</span></div><h3>${esc(w.title)}</h3>${w.access?`<p>${esc(w.venue??"Venue unavailable")} / access ${esc(w.access)}</p>`:""}<p>${firstAuthors}</p>${remainingAuthors}${truncation}${sourceDetails}${link?`<a href="${esc(link)}" target="_blank" rel="noreferrer">Source ↗</a>`:''}<div class="work-actions">${saved?`<span class="pill live">SAVED</span><button data-command="SET_PRIORITY" data-work="${esc(w.id)}" data-value="high">High priority</button>`:`<button class="primary" data-command="SAVE_WORK" data-work="${esc(w.id)}">Save</button>`}</div></article>`;
  }function savedCard(w){return`<article class="saved"><h3>${esc(w.title)}</h3><div class="saved-controls"><select aria-label="Priority for ${esc(w.title)}" data-priority="${esc(w.id)}"><option ${w.priority==='low'?'selected':''}>low</option><option ${w.priority==='medium'?'selected':''}>medium</option><option ${w.priority==='high'?'selected':''}>high</option></select><form data-form="tag" data-work="${esc(w.id)}"><input name="tag" maxlength="80" aria-label="Add tag to ${esc(w.title)}" placeholder="Add tag" required><button type="submit">Add</button></form></div><textarea aria-label="Private note for ${esc(w.title)}" data-note="${esc(w.id)}" maxlength="4000" rows="2" placeholder="Note">${esc(w.note)}</textarea><div class="tags">${(w.tags??[]).map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div></article>`;}
  function automations(){return`<section class="page">${head('SAFE EXECUTION','Automations','Choose when to run, which papers to match, and what to change. Review the effects before enabling your rule.')}<div class="builder"><form data-form="automation" class="form-grid"><label>Name<input name="name" value="Recent high-signal research" maxlength="120" required></label><label>Trigger<select name="trigger"><option value="AFTER_SEARCH">After search</option><option value="WORKSPACE_OPEN">Workspace open</option><option value="MANUAL">Manual / agent</option></select></label><label>Minimum year<input name="minYear" type="number" min="1900" max="2100" value="2024"></label><label>Minimum citations<input name="minCitations" type="number" min="0" value="50"></label><label>Priority<select name="priority"><option value="none">No change</option><option>low</option><option>medium</option><option selected>high</option></select></label><label>Tag<input name="tag" value="review" maxlength="80"></label><label>Max items<input name="maxItems" type="number" min="1" max="25" value="5"></label><label class="check"><input name="onlyUnsaved" type="checkbox" checked>Only unsaved works</label><button class="primary wide">Preview exact effects</button></form>${automationPreview&&automationDraft?`<div class="preview-panel"><p class="eyebrow signal">PREVIEW — NO CHANGES APPLIED</p><h2>${automationPreview.matches.length} matching work(s)</h2><p>${automationPreview.plannedOperations} semantic operations planned.</p><code>${esc(automationPreview.fingerprint.slice(0,20))}…</code><button data-enable-automation class="primary">Enable this exact rule</button></div>`:''}</div><section class="section"><div class="section-bar"><h2>Configured automations</h2><span>${state.automations.length}</span></div>${state.automations.length?`<div class="automation-list">${state.automations.map(a=>`<article><div><span class="pill ${a.enabled?'live':''}">${a.enabled?'ACTIVE':'PAUSED'}</span><h3>${esc(a.name)}</h3><p>${esc(a.trigger.replaceAll('_',' '))} · max ${a.maxItemsPerRun}</p></div><div><button data-run-auto="${esc(a.id)}">Run now</button><button data-toggle-auto="${esc(a.id)}">${a.enabled?'Pause':'Resume'}</button></div></article>`).join('')}</div>`:`<div class="empty"><h3>No rules yet.</h3><p>Load live research first if you want a meaningful preview.</p></div>`}</section></section>`;}
  function trace(slot){const d=state.demos[slot];return d.length?`<ol class="trace">${d.map((x,i)=>{const args=x.kind==='SET_NOTE'?{workId:x.args?.workId,note:'[private note omitted]'}:x.args;return`<li><span>${i+1}</span><b>${esc(x.kind)}</b><code>${esc(JSON.stringify(args))}</code></li>`;}).join('')}</ol>`:`<div class="empty compact"><p>No actions captured.</p></div>`;}
  function teach(){return`<section class="page">${head('PROGRAMMING BY DEMONSTRATION','Teach a tool','Save, tag or prioritize two different papers in the same order. Review which values change before installing your routine.')}<div class="teach-grid"><article><div class="section-bar"><h2>Demo A</h2><button data-record="A" class="${state.recording==='A'?'primary':''}">${state.recording==='A'?'Recording…':'Record A'}</button></div>${trace('A')}</article><article><div class="section-bar"><h2>Demo B</h2><button data-record="B" class="${state.recording==='B'?'primary':''}">${state.recording==='B'?'Recording…':'Record B'}</button></div>${trace('B')}</article></div>${state.recording?`<div class="callout warn"><b>Demo ${state.recording} is active.</b><span>Go to Research and perform the semantic actions you want to teach.</span><button data-stop-recording>Finish demo</button></div>`:''}${state.demos.A.length&&state.demos.B.length&&!state.recording&&!state.teachingExamples?.length?`<form data-form="compile" class="compile"><label>Tool name<input name="name" value="triage_research" pattern="[A-Za-z0-9_. -]{1,128}" required></label><button class="primary">Install legacy two-example tool</button></form>`:''}<section class="section"><div class="section-bar"><h2>Installed learned tools</h2><span>${state.programs.length}</span></div>${state.programs.length?state.programs.map(p=>`<article class="program"><h3><code>${esc(p.name)}</code></h3><p>${esc(p.description)}</p><pre>${esc(JSON.stringify(p.inputSchema,null,2))}</pre><button type="button" data-toggle-exposure="${esc(p.name)}">${p.browserApproved===false?'Allow browser clients to run this tool':'Stop exposing this tool to browser clients'}</button></article>`).join(''):`<div class="empty"><p>No learned programs installed.</p></div>`}</section></section>`;}
  function tools(){return`<section class="page">${head('AGENT SURFACE','Tools','Check which tools your browser can use and run the workflows you have installed.')}<div class="connection ${webmcp.supported&&!webmcp.error?'good':''}"><div><p class="eyebrow">WEBMCP</p><h2>${webmcp.supported?(webmcp.error?'Registration error':`${webmcp.active.length} tools registered`):'Compatibility mode'}</h2><p>${webmcp.supported?'Using document.modelContext with abortable registrations.':'This browser does not expose document.modelContext. HTTP and MCP still work.'}</p></div><button data-refresh-webmcp>Refresh</button></div><section class="section"><div class="section-bar"><h2>${webmcp.active.length?'Active browser tools':'Built-in tool names'}</h2></div><div class="tool-grid">${(webmcp.active.length?webmcp.active:['kata_search_research','kata_workspace_summary','kata_list_automations','kata_run_automation','kata_list_learned_tools']).map(n=>`<article><span class="pill">${state.programs.some(p=>p.name===n)?'LEARNED':'BUILT IN'}</span><h3><code>${esc(n)}</code></h3></article>`).join('')}</div></section></section>`;}
  function developers(){
    const selectedTool=developerTools.find(tool=>tool.name===developerToolName)??developerTools[0];
    const options=developerTools.length
      ?developerTools.map(tool=>`<option value="${esc(tool.name)}"${tool.name===selectedTool?.name?' selected':''}>${esc(tool.name)}</option>`).join('')
      :'<option value="" disabled selected>Capabilities unavailable</option>';
    const schema=selectedTool?.inputSchema??{type:'object',properties:{}};
    const reference=apiReferencePage();
    return `<section class="page">${head('DEVELOPERS','KATA API reference','Explore KATA endpoints, read their input requirements, and send a real research query or tool request.')}
      <nav class="api-jump" aria-label="Developer tools"><a href="#api-reference">API endpoints</a><a href="#live-tool-console">Tool console</a><a href="#api-op-mcp-post">MCP connection</a></nav>
      <div class="protocol-cards">
        <article><span>RESEARCH</span><h2>GET /api/search</h2><p>Search OpenAlex or Crossref for live scholarly works.</p><a href="#api-op-search-get">View inputs ↓</a></article>
        <article><span>TOOLS</span><h2>POST /api/invoke</h2><p>Call a named KATA tool with schema checked arguments.</p><a href="#live-tool-console">Open console ↓</a></article>
        <article><span>MCP</span><h2>POST /api/mcp</h2><p>Connect an MCP client using the documented HTTP headers.</p><a href="#api-op-mcp-post">View connection ↓</a></article>
        <article><span>AGENT SCHEMAS</span><h2>GET /api/agents</h2><p>Get tool definitions for supported agent frameworks.</p><a href="#api-op-agents-get">View endpoint ↓</a></article>
      </div>
      ${reference}
      <section class="section api-console" id="live-tool-console">
        <div class="section-bar"><div><p class="eyebrow">POST /api/invoke</p><h2>Run a KATA tool</h2></div>${instructionButton('developers','API console')}</div>
        <p class="api-body-note">Choose a tool, check its required inputs, then send JSON arguments to this server. The console does not send browser library data.</p>
        <form data-form="developer" class="developer-console">
          <div class="api-console-fields">
            <section class="api-console-meta" aria-label="Tool and schema">
              <label class="api-field">KATA tool<select name="tool" aria-describedby="developer-tool-description" ${developerTools.length?'':'disabled'}>${options}</select></label>
              <p id="developer-tool-description" class="api-tool-description">${esc(selectedTool?.description||'The tool list could not be loaded.')}</p>
              <details class="api-schema"><summary>View this tool’s input schema</summary><pre id="developer-tool-schema"><code>${esc(JSON.stringify(schema,null,2))}</code></pre></details>
            </section>
            <section class="api-console-input" aria-label="Tool arguments">
              <label class="api-field api-arguments">Arguments in JSON<textarea name="args" rows="10" spellcheck="false" autocapitalize="off" autocomplete="off" aria-describedby="developer-arguments-help developer-json-status">${esc(developerArgs)}</textarea></label>
              <p id="developer-arguments-help" class="api-body-note">Enter a JSON object matching the selected tool’s input schema. The server validates it before execution.</p>
              <p id="developer-json-status" data-developer-json-status role="status" aria-live="polite">JSON is checked as you type. Required fields are listed in the schema.</p>
            </section>
          </div>
          <button class="primary wide" ${developerTools.length?'':'disabled'}>Send request</button>
        </form>
        <details class="api-output"><summary>Response · sensitive values masked</summary>
          <div class="api-response-actions"><button type="button" data-copy-api="developer-response">Copy masked response</button><button type="button" data-toggle-developer-secrets aria-pressed="false">Reveal sensitive values</button></div>
          <pre><code id="developer-response">${esc(maskSensitiveOutput(developerOutput,showSensitiveOutput))}</code></pre>
        </details>
        <p id="api-console-copy-status" role="status" aria-live="polite"></p>
      </section>
    </section>`;
  }
  function activityPage(){const entries=[...state.activity,...(state.workspace.activity??[])].sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,100);return`<section class="page">${head('AUDITABILITY','Activity','Review recent actions, automation runs, and errors in this browser.')}<div class="activity-list">${entries.length?entries.map(e=>`<article class="${e.type==='error'?'bad':''}"><div><span class="pill">${esc(e.source??e.type??'system')}</span><time>${esc(new Date(e.at).toLocaleString())}</time></div><p>${esc(e.message)}</p></article>`).join(''):`<div class="empty"><p>No activity yet.</p></div>`}</div></section>`;}
  function learn(){return`<section class="page docs">${head('OPERATIONS','Learn KATA','Use the instructions in each section to try it in your workspace.')}<article><h2>1. Load real candidates</h2><p>Research queries go to the selected OpenAlex or Crossref connector. Results are normalized and loaded into the browser-owned workspace.</p></article><article><h2>2. Build a safe automation</h2><p>Automations have explicit triggers, filters and allowlisted actions. Every activation requires a preview fingerprint bound to the current rule, candidates and saved-state boundary.</p></article><article><h2>3. Teach a new tool</h2><p>Record Demo A, repeat the same semantic actions on a different work as Demo B, then compile. Equal values remain literals; differing primitive values become JSON-Schema parameters.</p></article><article><h2>4. Connect agents</h2><p>Use browser WebMCP for the live page state, remote MCP for standardized agent clients, /api/invoke for generic HTTPS, or /api/agents for OpenAI/Anthropic tool schemas.</p></article><article><h2>Boundary</h2><p>Browser-local AFTER_SEARCH and WORKSPACE_OPEN triggers execute while KATA is open. Closing the tab stops these browser triggers.</p></article></section>`;}
  function settings(){const count=restorePreview?{works:Object.keys(restorePreview.data.workspace.knownWorks).length,saved:Object.keys(restorePreview.data.workspace.savedWorks).length,automations:restorePreview.data.automations.length,tools:restorePreview.data.programs.length,examples:(restorePreview.data.teachingExamples??[]).length+restorePreview.data.demos.A.length+restorePreview.data.demos.B.length}:null;return`<section class="page">${head('CONTROL PLANE','Settings','Connectivity, local data and recovery controls.')}<div class="settings-grid"><article><span>HTTP API</span><h2>${health?.ok?'Online':'Unavailable'}</h2><button data-health>Recheck</button></article><article><span>WebMCP</span><h2>${webmcp.supported?(webmcp.error?'Error':'Connected'):'Compatibility'}</h2><button data-refresh-webmcp>Re-register</button></article><article><span>Local workspace</span><h2>${Object.keys(state.workspace.savedWorks).length} saved works</h2><button data-export>Export JSON</button><button data-diagnostics>Export diagnostics without titles, queries or notes</button><details><summary>Clear activity</summary><p>This removes activity messages. Execution receipts for duplicate protection stay in the library.</p><button data-clear-history>Confirm clear activity</button></details></article><article><span>Reset</span><h2>Clear browser state</h2><button type="button" data-reset class="danger">Reset KATA</button></article></div><section class="section restore-panel"><h2>Library storage</h2><p>${storageBackend?.mode==='indexeddb'?'IndexedDB is active. Reset removes the current and recovery generations.':'This workspace uses browser local storage.'}</p>${storageBackend?.mode==='indexeddb'?'<button data-export-previous>Export previous generation</button>':storageBackend?.upgrade?'<p>Switch to transactional storage for larger libraries. The original is retained as a recovery generation. Close other editing tabs first.</p><button data-storage-upgrade>Move library to IndexedDB</button>':''}</section><section class="section restore-panel"><h2>Restore workspace backup</h2><p>Choose a JSON export from KATA. The file is checked and summarized before any saved data is replaced. Files over 10 MiB are rejected.</p><label class="restore-file">Workspace backup (.json)<input type="file" accept="application/json,.json" data-workspace-import></label>${restoreError?`<p class="restore-error" role="alert">${esc(restoreError)}</p>`:''}${count?`<div class="restore-preview"><h3>Backup validated</h3><p>${esc(restorePreview.fileName)} · ${count.works} known works · ${count.saved} saved works · ${count.automations} automations · ${count.tools} learned tools · ${count.examples} teaching examples</p><p>Restoring replaces the current workspace, including private notes and activity. Restored automations will be paused. Restored workflows need approval before they can be exposed to a browser client. Only restore trusted files. Export the current workspace first if you need to keep it.</p><button type="button" class="primary" data-restore-confirm>Restore this backup</button> <button type="button" data-restore-cancel>Cancel</button></div>`:''}</section>${resetConfirmation?`<div class="callout warn" role="alert"><b>Delete this browser’s saved KATA workspace?</b><span>This removes KATA workspace data saved in this browser. ${readUnavailable?'Reload with storage access to review or export the saved workspace before deleting it.':'Export JSON first if you want to keep a copy.'}</span>${resetConfirmation==='failed'?`<span>${human('WORKSPACE_RESET_FAILED')}</span>`:''}<div><button type="button" data-reset-cancel>Keep workspace</button> <button type="button" data-reset-confirm class="danger">Delete saved workspace</button></div></div>`:''}</section>`;}
  function notFound(){return`<section class="page">${head('404','Page not found','This route is not part of KATA.')}<button class="primary" data-go="/dashboard">Go to dashboard</button></section>`;}
  function recoveryNotice(){
    const notices=[];
    if(readUnavailable)notices.push('<b>Saved workspace could not be opened.</b><span>Edits stay in this tab. Export any edits, then allow browser storage and reload to open your saved workspace.</span><button type="button" data-export>Export this tab’s workspace</button>');
    else if(recoveryRaw!==null)notices.push('<b>Saved workspace could not be read.</b><span>The original saved bytes are preserved. Export them before resetting KATA; use a validated backup below to replace this record.</span><button data-export-corrupt>Export recovery file</button>');
    else if(persistenceUnavailable)notices.push('<b>Changes are not saved.</b><span>Browser storage is unavailable or the workspace changed in another tab. Export JSON from Settings before closing this tab.</span>');
    if(storageBackend?.mode!=='indexeddb'&&!workspacePersistence.supportsCrossTabLocks)notices.push('<b>Cross-tab write locking is unavailable.</b><span>KATA will check for stale workspace bytes, but this browser cannot serialize saves across tabs. Keep one editing tab open.</span>');
    return notices.length?`<div class="callout warn" role="alert">${notices.join('')}</div>`:'';
  }
  function shell(content){return`<div class="shell">${nav()}<main class="stage">${recoveryNotice()}${state.recording?`<div class="global-record"><span>${state.recordingPaused?'PAUSED':'REC'} Demo ${state.recording}</span><button data-stop-recording>Stop</button></div>`:''}${content}</main></div>`;}
  function render(){
    if(workspaceTransaction||disposed)return;
    disposeBook();
    renderContent();
    disposeBook=route==='/'?mountBook(root):()=>{};
    syncResearchControls();if(route==='/developers'&&!apiReferenceStarted)void loadApiReference();
  }
  function updateStatus(){
    if(route==='/')return;
    if(route==='/research'||route==='/teach'||route==='/settings'){
      const indicator=root.querySelector?.('.rail-status');
      const api=root.querySelector?.('[data-health]')?.previousElementSibling;
      if(api)api.textContent=health?.ok?'Online':health?'Unavailable':'Checking';
      const mcp=root.querySelector?.('[data-refresh-webmcp]')?.previousElementSibling;
      if(mcp)mcp.textContent=webmcp.supported?(webmcp.error?'Registration error':'Connected'):'Compatibility';
      if(indicator)indicator.innerHTML='<span>API '+(health?.ok?'online':health?'unavailable':'checking')+'</span><span>WebMCP '+(webmcp.supported?(webmcp.error?'error':'live'):'compat')+'</span>';
      return;
    }
    render();
  }
  function renderContent(){if(disposed)return;const page=route==='/'?landing():route==='/dashboard'?dashboard():route==='/research'?research():route==='/automations'?automations():route==='/teach'?teach():route==='/tools'?tools():route==='/developers'?developers():route==='/activity'?activityPage():route==='/learn'?learn():route==='/settings'?settings():notFound();root.innerHTML=route==='/'?`${recoveryNotice()}${page}`:shell(page);}
  function automationFromForm(form){const d=new FormData(form),actions=[{kind:'SAVE_WORK'}];if(d.get('priority')!=='none')actions.push({kind:'SET_PRIORITY',value:String(d.get('priority'))});const tag=String(d.get('tag')??'').trim();if(tag)actions.push({kind:'ADD_TAG',value:tag});return{name:String(d.get('name')),trigger:String(d.get('trigger')),filters:{minYear:d.get('minYear')?Number(d.get('minYear')):null,minCitations:d.get('minCitations')?Number(d.get('minCitations')):null,onlyUnsaved:d.get('onlyUnsaved')==='on'},actions,maxItemsPerRun:Number(d.get('maxItems')||5),enabled:true};}
  root.addEventListener('click',async event=>{const el=event.target.closest?.('a,button,[data-command]');if(!el)return;try{
    if(el.hasAttribute('data-copy-api')){
      const id=el.dataset.copyApi,block=root.querySelector('#'+CSS.escape(id));
      const status=el.closest('.api-example')?.querySelector('.api-example-status')??el.closest('.api-search-response')?.querySelector('[data-api-search-copy-status]')??root.querySelector('#api-console-copy-status');
      const isResponse=id==='developer-response'||id==='api-search-json';
      const value=id==='developer-response'?maskSensitiveOutput(developerOutput,false):id==='api-search-json'?maskSensitiveOutput(apiSearchOutput,false):(block?.textContent??'');
      try{if(!block||!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(value);if(status)status.textContent=isResponse?'Copied masked response.':'Copied request example.';}
      catch{if(status)status.textContent='Clipboard access is unavailable. Select the displayed request or response to copy it.';}
      return;
    }
    if(el.hasAttribute('data-toggle-api-search-secrets')){
      showApiSearchSecrets=!showApiSearchSecrets;
      const block=root.querySelector('#api-search-json');
      if(block)block.textContent=maskSensitiveOutput(apiSearchOutput,showApiSearchSecrets);
      el.textContent=showApiSearchSecrets?'Mask sensitive values':'Reveal sensitive values';
      el.setAttribute('aria-pressed',String(showApiSearchSecrets));return;
    }
    if(el.hasAttribute('data-toggle-developer-secrets')){
      showSensitiveOutput=!showSensitiveOutput;
      const block=root.querySelector('#developer-response');
      if(block)block.textContent=maskSensitiveOutput(developerOutput,showSensitiveOutput);
      el.textContent=showSensitiveOutput?'Mask sensitive values':'Reveal sensitive values';
      el.setAttribute('aria-pressed',String(showSensitiveOutput));return;
    }
    if(el.hasAttribute('data-toggle-mcp-token')){
      const field=root.querySelector('#api-mcp-token');
      if(field){field.type=field.type==='password'?'text':'password';el.textContent=field.type==='password'?'Show input':'Mask input';el.setAttribute('aria-pressed',String(field.type==='text'));}
      return;
    }
    if(el.hasAttribute('data-retry-api-reference')){
      apiReferenceStarted=false;apiReference=null;apiReferenceError=null;void loadApiReference();return;
    }
    if(workspaceTransaction&&!el.hasAttribute?.('data-kata-cancel')){event.preventDefault?.();return;}
    if(el.matches('a[data-nav]')){event.preventDefault();navigate(el.getAttribute('href'));return;}if(el.dataset.go){navigate(el.dataset.go);return;}if(el.dataset.command){await apply({kind:el.dataset.command,args:{workId:el.dataset.work,...(el.dataset.command==='SET_PRIORITY'?{priority:el.dataset.value}:{})}});return;}
    if(el.hasAttribute?.('data-next-research')){
      const {source,limit,filters,paging}=state.searchMeta??{};
      if(!paging?.next)return;
      await search(state.lastQuery,limit,'human',{provider:source,yearRange:filters?.publicationYear,
        workTypes:filters?.workTypes??[],browse:{...paging.facet,next:paging.next}});return;
    }
    if(el.dataset.record){if(state.recording)return;state.recordingPaused=false;state.recording=el.dataset.record;state.demos[state.recording]=[];await persist();navigate('/research');return;}if(el.hasAttribute('data-stop-recording')){const slot=state.recording;state.recording=null;state.recordingPaused=false;await activity(`Demo ${slot} recording stopped.`);render();return;}
    if(el.hasAttribute('data-enable-automation')){
      if(!automationDraft||!automationPreview)throw new Error('STALE_PREVIEW');
      const draft=automationDraft,prior=automationPreview,base=state.workspace;
      const checked=await previewAutomation(draft);
      if(workspaceTransaction||draft!==automationDraft||prior!==automationPreview||base!==state.workspace||checked.preview.fingerprint!==prior.fingerprint)throw new Error('STALE_PREVIEW');
      state.automations.push({...automationDraft,previewFingerprint:automationPreview.fingerprint});automationDraft=null;automationPreview=null;activity('Automation enabled.','human','automation');persist();render();return;}
    if(el.dataset.runAuto){await runAutomation(el.dataset.runAuto);return;}if(el.dataset.toggleAuto){const a=state.automations.find(x=>x.id===el.dataset.toggleAuto);if(a){a.enabled=!a.enabled;a.status=a.enabled?'active':'paused';persist();render();}return;}
    if(el.hasAttribute('data-refresh-webmcp')){await registry.refresh();render();return;}if(el.hasAttribute('data-health')){await refreshHealth();render();return;}if(el.hasAttribute('data-export-corrupt')){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([recoveryRaw],{type:'application/json'}));a.download='kata-workspace-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),0);return;}if(el.hasAttribute('data-export')){const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='kata-workspace.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),0);return;}if(el.hasAttribute('data-kata-cancel')){pendingResearch?.abort();return;}
    if(el.hasAttribute('data-toggle-exposure')){
      const p=state.programs.find(item=>item.name===el.dataset.toggleExposure);
      if(!p||!validProgram(p))throw Error('INVALID_PROGRAM');
      p.browserApproved=p.browserApproved===false;
      if(!await persist()){p.browserApproved=false;await registry.refresh();return;}
      await registry.refresh();render();return;
    }
    if(el.hasAttribute('data-clear-history')){
      if(workspaceTransaction||pendingResearch)return;
      state.activity=[];state.workspace.activity=[];
      await persist();render();return;
    }
    if(el.hasAttribute('data-kata-ris')){downloadCitations(state.workspace);return;}
    if(el.hasAttribute('data-storage-upgrade')&&storageBackend?.upgrade){
      if(pendingResearch||recoveryRaw!==null||readUnavailable||storageConflict)return;
      workspaceTransaction=true;
      try{
        await storageBackend.upgrade(JSON.stringify(state));
        location.reload();
      }catch{restoreError='Could not switch storage. The original library is still available. Reload and check storage space.';}
      finally{workspaceTransaction=false;render();}
      return;
    }
    if(el.hasAttribute('data-export-previous')&&storageBackend?.previous){
      const data=await storageBackend.previous();
      if(!data){restoreError='There is no earlier workspace generation here.';render();return;}
      const url=URL.createObjectURL(new Blob([data],{type:'application/json'})),link=document.createElement('a');
      link.href=url;link.download='kata-previous-workspace.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return;
    }
    if(el.hasAttribute('data-diagnostics')){
      const report={schemaVersion:1,createdAt:now(),location:storageBackend?.mode??'browser',crossTabLocks:workspacePersistence.supportsCrossTabLocks,
        apiAvailable:health?.ok===true,webMcpAvailable:webmcp.supported===true,registeredTools:webmcp.active.length,
        librarySize:Object.keys(state.workspace.savedWorks).length,workflowCount:state.programs.length,failedOperations:state.activity.filter(a=>a.type==='error').length,
        conflict:storageConflict,recovery:recoveryRaw!==null,persistenceUnavailable};
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
      link.download='kata-diagnostics.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);return;
    }
    if(el.hasAttribute('data-restore-cancel')){
      importAttempt++;restorePreview=null;restoreBase=null;restoreError=null;render();return;
    }
    if(el.hasAttribute('data-restore-confirm')){
      if(!restorePreview||pendingResearch||workspaceTransaction||JSON.stringify(state)!==restoreBase){
        restorePreview=null;restoreError='Workspace changed. Choose the backup again when editing has finished.';render();return;
      }
      const data=restorePreview.data;
      workspaceTransaction=true;
      try{
        if(!await workspacePersistence.save(data,{readUnavailable,allowRecoveryOverwrite:true,replace:true})){
          restoreError='Backup was not saved. Export any changes, then check other tabs and storage space.';return;
        }
        state=data;recoveryRaw=null;persistenceUnavailable=false;restorePreview=null;restoreBase=null;restoreError=null;
        resetConfirmation=null;searchDraft=null;researchError=null;automationDraft=null;automationPreview=null;
      }finally{workspaceTransaction=false;render();}
      await registry.refresh();return;
    }
    if(el.hasAttribute('data-reset')){resetConfirmation='confirm';render();queueMicrotask(()=>root.querySelector('[data-reset-cancel]')?.focus());return;}if(el.hasAttribute('data-reset-cancel')){resetConfirmation=null;render();queueMicrotask(()=>root.querySelector('[data-reset]')?.focus());return;}if(el.hasAttribute('data-reset-confirm')){if(pendingResearch)throw new Error('SEARCH_IN_PROGRESS');if(workspaceTransaction)return;
      const empty=defaultState();
      workspaceTransaction=true;
      try{
        if(!await workspacePersistence.save(empty,{readUnavailable,allowRecoveryOverwrite:true,clear:true})){
          resetConfirmation='failed';return;
        }
        state=empty;recoveryRaw=null;persistenceUnavailable=false;restorePreview=null;restoreError=null;restoreBase=null;importAttempt++;
      }finally{workspaceTransaction=false;render();}
      searchDraft=null;researchError=null;automationDraft=null;automationPreview=null;resetConfirmation=null;await registry.refresh();render();queueMicrotask(()=>root.querySelector('[data-reset]')?.focus());return;}
  }catch(error){activity(human(error.message,error.details),'human','error',{code:error.message});render();}});
  root.addEventListener('change',async event=>{const el=event.target;
    if(el.matches('form[data-form="developer"] select[name="tool"]')){
      developerToolName=el.value;
      const selected=developerTools.find(tool=>tool.name===developerToolName);
      const schema=root.querySelector('#developer-tool-schema'),description=root.querySelector('#developer-tool-description');
      if(schema)schema.textContent=JSON.stringify(selected?.inputSchema??{},null,2);
      if(description)description.textContent=selected?.description??'Input schema unavailable.';
      showSensitiveOutput=false;
      const response=root.querySelector('#developer-response'),reveal=root.querySelector('[data-toggle-developer-secrets]');
      if(response)response.textContent=maskSensitiveOutput(developerOutput,false);
      if(reveal){reveal.textContent='Reveal sensitive values';reveal.setAttribute('aria-pressed','false');}
      return;
    }
    if(el.matches('#api-mcp-reveal-example')){refreshMcpExample(root);return;}
    try{
    if(el.matches('[data-workspace-import]')){
      const token=++importAttempt,file=el.files?.[0];
      restorePreview=null;restoreError=null;restoreBase=JSON.stringify(state);
      if(!file){render();return;}
      try{
        if(file.size>MAX_WORKSPACE_BACKUP_BYTES)throw Error();
        const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        if(token!==importAttempt)return;
        restorePreview={fileName:file.name,data:parseWorkspaceBackup(raw)};
      }catch{
        if(token!==importAttempt)return;
        restoreError='Choose a valid KATA workspace JSON backup up to 10 MiB. Your current workspace was kept.';
      }
      render();return;
    }
    if(el.matches('[data-priority]'))await apply({kind:'SET_PRIORITY',args:{workId:el.dataset.priority,priority:el.value}});else if(el.matches('[data-note]'))await apply({kind:'SET_NOTE',args:{workId:el.dataset.note,note:el.value}});}catch(error){activity(human(error.message),'human','error');render();}});
  root.addEventListener('input',event=>{
    const target=event.target;
    if(target.form?.dataset.form==='search')searchDraft=readSearchForm(target.form);
    if(target.form?.dataset.form==='developer'&&target.name==='args'){
      developerArgs=target.value;
      const status=root.querySelector('[data-developer-json-status]');
      try{
        const parsed=JSON.parse(developerArgs);
        if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error();
        target.setAttribute('aria-invalid','false');
        if(status){status.textContent='Valid JSON object. The selected tool schema is checked by the server before execution.';status.dataset.invalid='false';}
      }catch{
        target.setAttribute('aria-invalid','true');
        if(status){status.textContent='Enter a valid JSON object before sending this request.';status.dataset.invalid='true';}
      }
    }
    if(target.id==='api-mcp-token')refreshMcpExample(root);
    if(target.closest?.('form[data-form="automation"]')){automationDraft=null;automationPreview=null;root.querySelector('.preview-panel')?.remove();}});
  root.addEventListener('submit',async event=>{const form=event.target;if(!(form instanceof HTMLFormElement)||!form.dataset.form)return;event.preventDefault();try{
    if(workspaceTransaction)return;
    if(form.dataset.form==='api-search'){
      const status=form.querySelector('[data-api-search-status]'),response=form.closest('.api-try')?.querySelector('[data-api-search-response]'),code=root.querySelector('#api-search-json'),submit=form.querySelector('button[type="submit"]');
      const params=new URLSearchParams();
      for(const [key,value] of new FormData(form).entries())if(String(value).trim())params.append(key,String(value));
      apiSearchOutput='';showApiSearchSecrets=false;
      const revealButton=form.closest('.api-try')?.querySelector('[data-toggle-api-search-secrets]');
      if(revealButton){revealButton.textContent='Reveal sensitive values';revealButton.setAttribute('aria-pressed','false');}
      if(code)code.textContent='';
      if(response)response.hidden=true;
      if(status)status.textContent='Sending GET request…';if(submit)submit.disabled=true;
      try{
        const data=await request('/api/search?'+params.toString());
        apiSearchOutput=JSON.stringify(data,null,2);
        if(code)code.textContent=maskSensitiveOutput(apiSearchOutput,false);
        if(response)response.hidden=false;
        if(status)status.textContent='HTTP 200 · '+(Array.isArray(data.works)?data.works.length:0)+' results. No papers were saved.';
      }catch(error){if(status)status.textContent=human(error.message,error.details);}
      finally{if(submit)submit.disabled=false;}
      return;
    }
    if(form.dataset.form==='search'){
      researchError=null;
      searchDraft=readSearchForm(form);
      const {query,limit,provider,from,to,workTypes}=searchDraft;
      if(!Number.isInteger(limit)||limit<1||limit>25)throw new Error('INVALID_ARGUMENTS');
      let yearRange;
      if(from!==''||to!==''){
        if(!/^\d{1,4}$/.test(from)||!/^\d{1,4}$/.test(to))throw new Error('INVALID_YEAR_RANGE');
        yearRange={from:Number(from),to:Number(to)};
      }
      const fields=new FormData(form);
      const browse=fields.get('browse')==='yes'?Object.fromEntries(['author','institution','venue','access'].map(k=>[k,String(fields.get(k)??'').trim()])):null;
      if(!browse&&['author','institution','venue','access'].some(key=>fields.get(key)))throw new Error('ENABLE_PAGING');
      await search(query,limit,'human',{provider,yearRange,workTypes,browse});
    }
    else if(form.dataset.form==='tag'){const tag=String(new FormData(form).get('tag')??'').trim();if(tag)await apply({kind:'ADD_TAG',args:{workId:form.dataset.work,tag}});}
    else if(form.dataset.form==='automation'){const definition=automationFromForm(form),out=await previewAutomation(definition);automationDraft=out.automation;automationPreview=out.preview;render();}
    else if(form.dataset.form==='compile'){
      if([...state.demos.A,...state.demos.B].some(c=>c.kind==='SET_NOTE'))throw new Error('PRIVATE_RECORDING');
      const name=String(new FormData(form).get('name'));
      const demos=[state.demos.A,state.demos.B].map(d=>d.map(({kind,args})=>({kind,args:{workId:args.workId,...(kind==='ADD_TAG'?{tag:args.tag}:{}),...(kind==='SET_PRIORITY'?{priority:args.priority}:{})}})));
      const prior=JSON.stringify(state.demos);
      const data=await request('/api/compile',{method:'POST',body:{name,demos}});
      if(prior!==JSON.stringify(state.demos)||workspaceTransaction||state.recording)throw Error('STALE_PREVIEW');
      if(state.programs.some(p=>p.name===data.program.name))throw new Error('DUPLICATE_TOOL_NAME');state.programs.push(data.program);state.demos={A:[],B:[]};activity(`${data.program.name} compiled and installed.`,'human','tool');persist();await registry.refresh();navigate('/tools');}
    else if(form.dataset.form==='developer'){showSensitiveOutput=false;const d=new FormData(form);developerToolName=String(d.get('tool'));developerArgs=String(d.get('args')??'{}');let args;try{args=JSON.parse(developerArgs);}catch{const input=form.querySelector('textarea[name="args"]'),status=form.querySelector('[data-developer-json-status]');input?.setAttribute('aria-invalid','true');if(status){status.textContent='Enter a valid JSON object before sending this request.';status.dataset.invalid='true';}throw new Error('INVALID_JSON');}if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('INVALID_ARGUMENTS');const data=await request('/api/invoke',{method:'POST',body:{name:developerToolName,arguments:args}});developerOutput=JSON.stringify(data.result??null,null,2);render();}
  }catch(error){const message=human(error.message,error.details);if(form.dataset.form==='search')researchError=message;activity(message,'human','error',{code:error.message});developerOutput=JSON.stringify({ok:false,error:error.message,details:error.details??null},null,2);render();}});
  async function refreshHealth(){try{health=await request('/api/health');}catch(error){health={ok:false,error:error.message};}updateStatus();}
  const pop=()=>{showSensitiveOutput=false;showApiSearchSecrets=false;route=location.pathname;render();};window.addEventListener('popstate',pop);render();refreshHealth();refreshDeveloperTools();registry.refresh();queueMicrotask(()=>{if(state.automations.some(a=>a.enabled&&a.trigger==='WORKSPACE_OPEN'))void runTrigger('WORKSPACE_OPEN',Object.values(state.workspace.knownWorks));});
  return{dispose(){disposed=true;disposeBook();window.removeEventListener('popstate',pop);registry.dispose();disposeWorkflowStudio();disposeInstructions();},navigate};
}

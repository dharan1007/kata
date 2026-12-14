// Shared by the local library, the program executor and the public command registry.
const PRIORITIES=new Set(['low','medium','high']);
const clone=value=>structuredClone(value);
const iso=()=>new Date().toISOString();
const own=(obj,key)=>Object.hasOwn(obj,key)?obj[key]:undefined;
const setOwn=(obj,key,value)=>Object.defineProperty(obj,key,{value,writable:true,enumerable:true,configurable:true});
export function ensureWorkspace(ws){if(!ws||ws.version!==1||[ws.knownWorks,ws.savedWorks,ws.runs].some(value=>!value||typeof value!=='object'||Array.isArray(value)))throw new Error('INVALID_WORKSPACE');}
export function text(v,max,code){const s=String(v??'').trim(); if(!s||s.length>max)throw new Error(code); return s;}

export function applyCommand(workspace,command){
  ensureWorkspace(workspace); if(!command||typeof command!=='object'||!command.args)throw new Error('INVALID_COMMAND');
  const next=clone(workspace), {kind,args}=command; const workId=text(args.workId,128,'INVALID_WORK_ID');
  const known=own(next.knownWorks,workId), saved=own(next.savedWorks,workId);
  if(kind==='SAVE_WORK'){
    if(!known)throw new Error('UNKNOWN_WORK');
    if(!saved) setOwn(next.savedWorks,workId,{...clone(known),priority:'medium',tags:[],note:'',savedAt:iso()});
  } else if(kind==='SET_PRIORITY'){
    if(!saved)throw new Error('WORK_NOT_SAVED'); if(!PRIORITIES.has(args.priority))throw new Error('INVALID_PRIORITY'); saved.priority=args.priority;
  } else if(kind==='ADD_TAG'){
    if(!saved)throw new Error('WORK_NOT_SAVED'); const tag=text(args.tag,80,'INVALID_TAG'); if(!saved.tags.includes(tag)){ if(saved.tags.length>=32)throw new Error('TAG_LIMIT'); saved.tags.push(tag); }
  } else if(kind==='SET_NOTE'){
    if(!saved)throw new Error('WORK_NOT_SAVED'); const note=String(args.note??''); if(note.length>4000)throw new Error('INVALID_NOTE'); saved.note=note;
  } else throw new Error('INVALID_COMMAND_KIND');
  return next;
}


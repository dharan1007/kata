import {compileTraces} from '../compiler/index.js';
import {verifyKirProgram} from '../verifier/index.js';
import {executeProgram} from './engine.js';

import {scope,reject,keysFor,validateValue,validateResearchGraph} from '../shared/research-graph.js';

// The trace records when KATA imported the submitted commands. The caller
// supplies examples, never an execution grant or a transport to dispatch.
function trace(demo,index,at){
  if(!Array.isArray(demo)||demo.length<1||demo.length>32)reject();
  const events=demo.map((step,i)=>{
    const {kind,args}=step??{};
    for(const key of keysFor(kind,args))validateValue(key,args[key]);
    const input={...args};
    if(kind==='SET_NOTE')input.note='';
    const operation={semanticId:kind,input,capabilities:[scope],authorizationScopes:[scope],
      effect:{class:'REVERSIBLE_WRITE',idempotency:'intrinsic'},outputSchema:true};
    return {id:'action'+i,seq:i+1,kind:'ACTION_COMPLETED',at,parents:i?['action'+(i-1)]:[],payload:{operation}};
  });
  events.push({id:'complete',seq:events.length+1,kind:'TRACE_COMPLETED',at,parents:[events.at(-1).id],payload:{status:'success'}});
  return {traceVersion:1,id:'demo'+index,startedAt:at,source:{kind:'KATA_COMMAND',authority:'caller-authorized'},events};
}

export function compileResearchProgram(name,demos){
  if(!Array.isArray(demos)||demos.length<2||demos.length>64)reject();
  const normalized=name.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g,'_').replace(/^_+|_+$/g,'');
  if(!normalized||normalized.length>128||normalized.startsWith('kata_'))throw new Error('INVALID_TOOL_NAME');
  const at=new Date().toISOString();
  const compiled=compileTraces(normalized,demos.map((demo,i)=>trace(demo,i,at)));
  if(compiled.status!=='COMPILED')return compiled;
  const {program}=compiled;
  const properties={},bindings=new Map();
  // A paper selected once and used by several actions has one shared input.
  for(const [index,node] of program.graph.nodes.entries()){
    const args=node.spec.arguments;
    for(const [key,value] of Object.entries(args)){
      if(!value?.$param && key!=='note')continue;
      const signature=key==='note'?'note:'+index:JSON.stringify([key,...demos.map(d=>d[index].args[key])]);
      if(!bindings.has(signature)){
        let parameter=key,n=2;
        while(Object.hasOwn(properties,parameter))parameter=key+n++;
        bindings.set(signature,parameter);
        properties[parameter]=key==='priority'?{type:'string',enum:['low','medium','high']}:
          {type:'string',minLength:key==='note'?0:1,maxLength:key==='workId'?128:key==='tag'?80:4000};
      }
      args[key]={$param:bindings.get(signature)};
    }
  }
  program.inputSchema={type:'object',properties,required:Object.keys(properties),additionalProperties:false};
  program.description=program.graph.nodes.map(n=>n.spec.target.name).join(' → ');
  validateResearchGraph(program);
  const verification=verifyKirProgram(program);
  if(!verification.ok)reject();
  return {...compiled,evidence:{...compiled.evidence,parameterCount:program.inputSchema.required.length,
    programHash:verification.summary.programHash}};
}

// Only the linear research subset can mutate an in-memory snapshot. A graph
// containing remote effects, unsupported control flow or stale bindings fails
// before the first command. Never use a client-supplied target as a URL.
export function executeResearchProgram(program,input,workspace,signal){
  signal?.throwIfAborted();
  const steps=validateResearchGraph(program,input);
  try{if(!verifyKirProgram(program).ok)reject();}catch{reject();}
  const result=executeProgram({inputSchema:program.inputSchema,steps},input,workspace);
  signal?.throwIfAborted();
  return result;
}

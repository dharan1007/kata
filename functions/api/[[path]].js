import agents from '../../api/agents.js';
import capabilities from '../../api/capabilities.js';
import commercialReadiness from '../../api/commercial-readiness.js';
import compile from '../../api/compile.js';
import execute from '../../api/execute.js';
import health from '../../api/health.js';
import invoke from '../../api/invoke.js';
import mcp from '../../api/mcp.js';
import openapi from '../../api/openapi.js';
import pricing from '../../api/pricing.js';
import search from '../../api/search.js';
import triage from '../../api/triage.js';
import {handleCitationAudit} from '../../lib/server/citation-audit.js';

const handlers=Object.freeze({agents,capabilities,'commercial-readiness':commercialReadiness,compile,execute,health,invoke,mcp,openapi,pricing,search,triage});
const SECURITY_HEADERS={
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Origin-Agent-Cluster':'?1',
  'Strict-Transport-Security':'max-age=63072000; includeSubDomains; preload'
};

function emitter(){
  const listeners=new Map();
  return{
    on(name,listener){const set=listeners.get(name)??new Set();set.add(listener);listeners.set(name,set);return this;},
    off(name,listener){listeners.get(name)?.delete(listener);return this;},
    emit(name){for(const listener of listeners.get(name)??[])listener();}
  };
}

function adaptRequest(request){
  const events=emitter();
  const onAbort=()=>events.emit('aborted');
  request.signal.addEventListener('abort',onAbort,{once:true});
  const req=Object.assign(events,{
    method:request.method,
    url:request.url,
    signal:request.signal,
    headers:Object.fromEntries(request.headers),
    async *[Symbol.asyncIterator](){
      if(!request.body)return;
      const reader=request.body.getReader();
      try{while(true){const {done,value}=await reader.read();if(done)return;yield Buffer.from(value);}}
      finally{reader.releaseLock();}
    }
  });
  return{req,cleanup:()=>request.signal.removeEventListener('abort',onAbort)};
}

function adaptResponse(){
  const events=emitter(),headers=new Headers();
  let status=200,body=null,ended=false;
  const res=Object.assign(events,{
    setHeader(name,value){headers.set(name,String(value));return this;},
    status(code){status=code;return this;},
    json(value){if(!headers.has('content-type'))headers.set('Content-Type','application/json; charset=utf-8');body=JSON.stringify(value);ended=true;return this;},
    end(value){body=value??null;ended=true;return this;},
    get writableEnded(){return ended;}
  });
  return{res,response(){return new Response(status===204||status===304?null:body,{status,headers});}};
}

export async function onRequest({request,env}){
  const url=new URL(request.url);
  let route=url.pathname;
  if(route==='/api/citation-audit'||route==='/api/webhook/billing'){
    const output=await handleCitationAudit(request,env,route);
    for(const [name,value] of Object.entries(SECURITY_HEADERS))output.headers.set(name,value);
    return output;
  }
  if(route==='/api/openalex/search')route='/api/search';
  if(route==='/api/readiness/commercial')route='/api/commercial-readiness';
  const handler=route.startsWith('/api/')?handlers[route.slice('/api/'.length)]:null;
  const {req,cleanup}=adaptRequest(request);
  const {res,response}=adaptResponse();
  try{
    if(!handler){res.status(404).json({error:'NOT_FOUND'});}
    else await handler(req,res,{env});
    const output=response();
    for(const[name,value]of Object.entries(SECURITY_HEADERS))output.headers.set(name,value);
    return output;
  }catch{
    return new Response(JSON.stringify({ok:false,error:{code:'INTERNAL_ERROR',message:'Internal server error'}}),{status:500,headers:{...SECURITY_HEADERS,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  }finally{cleanup();}
}

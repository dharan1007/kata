import {readJsonBody,send} from '../lib/server/http.js';
import {handleMcpRequest,MCP_VERSION,LEGACY_MCP_VERSION} from '../lib/server/mcp.js';

const SERVER_INFO={name:'kata-webmcp',version:'3.0.0'};
const SERVER_INFO_META='io.modelcontextprotocol/serverInfo';

function allowedOrigins(env=process.env){
  return String(env.MCP_ALLOWED_ORIGINS??'').split(',').map(x=>x.trim()).filter(Boolean);
}

function applyCors(req,res,origins){
  const origin=req.headers?.origin??req.headers?.Origin;
  if(!origin)return true;
  if(!origins.includes(origin))return false;
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  return true;
}

function requestMediaType(req){
  const raw=req.headers?.['content-type']??req.headers?.['Content-Type'];
  return String(raw??'').split(';',1)[0].trim().toLowerCase();
}

function acceptedMediaTypes(req){
  const raw=req.headers?.accept??req.headers?.Accept;
  const accepted=new Set();
  for(const entry of String(raw??'').split(',')){
    const parts=entry.split(';').map(x=>x.trim()).filter(Boolean);
    const mediaType=String(parts.shift()??'').toLowerCase();
    if(!mediaType)continue;
    const qPart=parts.find(x=>x.toLowerCase().startsWith('q='));
    const q=qPart==null?1:Number(qPart.slice(2));
    if(Number.isFinite(q)&&q>0)accepted.add(mediaType);
  }
  return accepted;
}

function acceptsMcpResponses(req){
  const accepted=acceptedMediaTypes(req);
  return accepted.has('application/json')&&accepted.has('text/event-stream');
}

function transportError(error){
  if(error?.message==='PAYLOAD_TOO_LARGE')return{status:413,code:-32600,message:'Payload too large'};
  if(error?.message==='INVALID_JSON')return{status:400,code:-32700,message:'Parse error'};
  return{status:500,code:-32603,message:'Internal error'};
}

function protocolHeader(req){
  return req.headers?.['mcp-protocol-version']??req.headers?.['MCP-Protocol-Version'];
}

function transportErrorBody(req,failure){
  const error={code:failure.code,message:failure.message};
  if(protocolHeader(req)===MCP_VERSION){
    error._meta={[SERVER_INFO_META]:SERVER_INFO};
  }
  return{jsonrpc:'2.0',id:null,error};
}

function requestCancellation(req,res){
  const protocol=protocolHeader(req);
  if(protocol!==MCP_VERSION)return{signal:undefined,cleanup(){}};
  const controller=new AbortController();
  const abort=()=>{if(!controller.signal.aborted)controller.abort(new Error('CLIENT_DISCONNECTED'));};
  const close=()=>{if(!res.writableEnded)abort();};
  req.on?.('aborted',abort);
  res.on?.('close',close);
  return{signal:controller.signal,cleanup(){req.off?.('aborted',abort);res.off?.('close',close);}};
}

export default async function handler(req,res,{env=process.env}={}){
  const origins=allowedOrigins(env);
  const corsAllowed=applyCors(req,res,origins);
  if(req.method==='OPTIONS'){
    if(!corsAllowed)return send(res,403,{error:'ORIGIN_NOT_ALLOWED'},{Vary:'Origin'});
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id');
    res.setHeader('Access-Control-Max-Age','600');
    return res.status(204).end();
  }
  if(!corsAllowed)return send(res,403,{error:'ORIGIN_NOT_ALLOWED'},{Vary:'Origin'});
  if(req.method!=='POST')return send(res,405,{error:'METHOD_NOT_ALLOWED'},{Allow:'POST, OPTIONS'});
  if(requestMediaType(req)!=='application/json')return send(res,415,transportErrorBody(req,{code:-32600,message:'MCP POST requests require Content-Type: application/json'}));
  if(!acceptsMcpResponses(req))return send(res,406,transportErrorBody(req,{code:-32000,message:'Not Acceptable: MCP clients must accept both application/json and text/event-stream'}));
  const cancellation=requestCancellation(req,res);
  try{
    const body=await readJsonBody(req,262144);
    const out=await handleMcpRequest({headers:req.headers??{},body},{signal:cancellation.signal,env});
    for(const[k,v]of Object.entries(out.headers??{}))res.setHeader(k,v);
    if(out.body===undefined)return res.status(out.status).end();
    return send(res,out.status,out.body);
  }catch(error){
    const failure=transportError(error);
    return send(res,failure.status,transportErrorBody(req,failure));
  }finally{
    cancellation.cleanup();
  }
}

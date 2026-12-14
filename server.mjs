import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import agents from './api/agents.js';
import capabilities from './api/capabilities.js';
import commercialReadiness from './api/commercial-readiness.js';
import compile from './api/compile.js';
import execute from './api/execute.js';
import health from './api/health.js';
import invoke from './api/invoke.js';
import mcp from './api/mcp.js';
import openapi from './api/openapi.js';
import pricing from './api/pricing.js';
import search from './api/search.js';
import triage from './api/triage.js';

const ROOT=path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST=path.join(ROOT,'dist');
const API_HANDLERS=Object.freeze({
  agents,capabilities,'commercial-readiness':commercialReadiness,compile,execute,health,invoke,mcp,openapi,pricing,search,triage
});
const SPA_ROUTES=new Set(['/dashboard','/research','/automations','/teach','/tools','/developers','/activity','/learn','/settings']);
const MIME_TYPES=Object.freeze({
  '.woff2':'font/woff2',
  '.css':'text/css; charset=utf-8',
  '.html':'text/html; charset=utf-8',
  '.ico':'image/x-icon',
  '.js':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8',
  '.png':'image/png',
  '.svg':'image/svg+xml',
  '.txt':'text/plain; charset=utf-8',
  '.webmanifest':'application/manifest+json; charset=utf-8'
});

function securityHeaders(response){
  response.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  response.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  response.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  response.setHeader('X-Content-Type-Options','nosniff');
  response.setHeader('X-Frame-Options','DENY');
  response.setHeader('Origin-Agent-Cluster','?1');
}

function adaptResponse(response){
  return{
    setHeader(name,value){response.setHeader(name,value);},
    status(code){response.statusCode=code;return this;},
    json(value){
      if(response.writableEnded)return this;
      if(!response.hasHeader('Content-Type'))response.setHeader('Content-Type','application/json; charset=utf-8');
      response.end(JSON.stringify(value));
      return this;
    },
    end(...args){return response.end(...args);},
    on(...args){response.on(...args);return this;},
    off(...args){response.off(...args);return this;},
    get writableEnded(){return response.writableEnded;}
  };
}

function sendText(response,status,body){
  response.statusCode=status;
  response.setHeader('Content-Type','text/plain; charset=utf-8');
  response.setHeader('Cache-Control','no-store');
  response.end(body);
}

function safeStaticPath(pathname,distRoot){
  let decoded;
  try{decoded=decodeURIComponent(pathname);}catch{return null;}
  if(decoded.includes('\\')||decoded.includes('\0'))return null;
  const relative=decoded.replace(/^\/+/, '')||'index.html';
  const target=path.resolve(distRoot,relative);
  const rel=path.relative(distRoot,target);
  if(rel==='..'||rel.startsWith(`..${path.sep}`)||path.isAbsolute(rel))return null;
  return target;
}

async function serveStatic(request,response,url,distDir){
  if(request.method!=='GET'&&request.method!=='HEAD'){
    response.setHeader('Allow','GET, HEAD');
    return sendText(response,405,'Method not allowed');
  }
  const pathname=SPA_ROUTES.has(url.pathname)?'/index.html':url.pathname;
  const unresolved=safeStaticPath(pathname,distDir);
  if(!unresolved)return sendText(response,400,'Invalid path');
  try{
    const root=await fs.realpath(distDir);
    const actual=await fs.realpath(unresolved);
    const rel=path.relative(root,actual);
    if(rel==='..'||rel.startsWith(`..${path.sep}`)||path.isAbsolute(rel))return sendText(response,404,'Not found');
    const metadata=await fs.stat(actual);
    if(!metadata.isFile())return sendText(response,404,'Not found');
    response.statusCode=200;
    response.setHeader('Content-Type',MIME_TYPES[path.extname(actual).toLowerCase()]??'application/octet-stream');
    response.setHeader('Content-Length',metadata.size);
    response.setHeader('Cache-Control',pathname==='/index.html'?'no-cache':'public, max-age=300');
    if(request.method==='HEAD')return response.end();
    return response.end(await fs.readFile(actual));
  }catch(error){
    if(error?.code==='ENOENT'||error?.code==='ENOTDIR')return sendText(response,404,'Not found');
    throw error;
  }
}

function apiRoute(pathname){
  if(pathname==='/api/openalex/search')return'/api/search';
  if(pathname==='/api/readiness/commercial')return'/api/commercial-readiness';
  return pathname;
}

function loopbackRequestOrigin(request){
  const host=request.headers.host;
  if(typeof host!=='string')return null;
  let url;
  try{url=new URL(`http://${host}`);}catch{return null;}
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname.toLowerCase())||url.username||url.password||url.pathname!=='/'||url.search||url.hash||Number(url.port||80)!==request.socket.localPort)return null;
  return url.origin;
}

function sameOriginBrowserRequest(request,requestOrigin){
  const origin=request.headers.origin;
  if(origin!==undefined){
    let parsed;
    try{parsed=new URL(origin);}catch{return false;}
    if(parsed.protocol!=='http:'||parsed.origin!==origin||parsed.origin!==requestOrigin)return false;
  }
  const fetchSite=request.headers['sec-fetch-site'];
  return fetchSite===undefined||fetchSite==='same-origin'||fetchSite==='none';
}

export function createKataServer({distDir=DEFAULT_DIST,logger=console}={}){
  const root=path.resolve(distDir);
  const server=createServer({maxHeaderSize:16*1024},async(request,response)=>{
    securityHeaders(response);
    const requestOrigin=loopbackRequestOrigin(request);
    if(!requestOrigin)return sendText(response,421,'Loopback Host required');
    if(!sameOriginBrowserRequest(request,requestOrigin))return sendText(response,403,'Cross-origin request denied');
    let url;
    try{url=new URL(request.url??'/',`http://${request.headers.host??'localhost'}`);}catch{return sendText(response,400,'Invalid request URL');}

    if(url.pathname.startsWith('/api/')){
      const route=apiRoute(url.pathname);
      const name=route.slice('/api/'.length);
      const handler=API_HANDLERS[name];
      if(!handler)return sendText(response,404,'Not found');
      const adapted=adaptResponse(response);
      const cancellation=attachDisconnectSignal(request,response);
      try{await handler(request,adapted);}catch(error){
        logger.error?.('KATA API handler failed',{route,code:String(error?.code??error?.message??'INTERNAL_ERROR')});
        if(!response.headersSent)sendText(response,500,'Internal server error');
        else if(!response.writableEnded)response.destroy();
      }finally{
        cancellation.cleanup();
      }
      return;
    }

    try{await serveStatic(request,response,url,root);}catch(error){
      logger.error?.('KATA static response failed',{code:String(error?.code??'INTERNAL_ERROR')});
      if(!response.headersSent)sendText(response,500,'Internal server error');
      else if(!response.writableEnded)response.destroy();
    }
  });
  server.requestTimeout=30000;
  server.headersTimeout=10000;
  server.keepAliveTimeout=5000;
  server.maxRequestsPerSocket=100;
  return server;
}

function attachDisconnectSignal(request,response){
  const controller=new AbortController();
  const abort=()=>{if(!controller.signal.aborted)controller.abort(new Error('CLIENT_DISCONNECTED'));};
  const requestClose=()=>{if(!request.complete)abort();};
  const responseClose=()=>{if(!response.writableEnded)abort();};
  const previousSignal=Object.getOwnPropertyDescriptor(request,'signal');
  Object.defineProperty(request,'signal',{configurable:true,enumerable:previousSignal?.enumerable??false,value:controller.signal});
  request.on('close',requestClose);
  response.on('close',responseClose);
  return{cleanup(){
    request.off('close',requestClose);
    response.off('close',responseClose);
    if(previousSignal)Object.defineProperty(request,'signal',previousSignal);
    else delete request.signal;
  }};
}

function parsePort(value){
  const port=Number(value??4173);
  if(!Number.isInteger(port)||port<0||port>65535)throw new Error('PORT must be an integer from 0 to 65535.');
  return port;
}

async function main(){
  const host=String(process.env.KATA_HOST??'127.0.0.1').trim();
  if(!host)throw new Error('KATA_HOST must not be empty.');
  const port=parsePort(process.env.PORT);
  const server=createKataServer();
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,host,resolve);
  });
  const address=server.address();
  process.stdout.write(`KATA self-host server listening at http://${host}:${address.port}\n`);
  const shutdown=()=>server.close(error=>{if(error){process.stderr.write('KATA server shutdown failed.\n');process.exitCode=1;}});
  process.once('SIGINT',shutdown);
  process.once('SIGTERM',shutdown);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(error=>{process.stderr.write(`KATA_SERVER_ERROR ${String(error?.message||error).replace(/[\r\n]+/g,' ')}\n`);process.exitCode=1;});
}

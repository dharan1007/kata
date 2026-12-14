#!/usr/bin/env node
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {TeamWorkspace} from '../lib/runtime/team-workspace.js';

const [command,org,folder,admin]=process.argv.slice(2);
const help='Usage: kata-team init ORGANIZATION DIRECTORY ADMIN_CERT.pem | kata-team serve ORGANIZATION DIRECTORY';
function send(res,status,payload){
  res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'"});
  res.end(JSON.stringify(payload));
}
async function main(){
  if(!command||command==='--help'){console.log(help);return;}
  if(!['init','serve'].includes(command)||!org||!folder)throw Error('INVALID_TEAM_ARGUMENTS');
  if(process.platform!=='win32')process.umask(0o077);
  const team=new TeamWorkspace({organization:org,directory:folder});
  if(command==='init'){
    try{console.log(JSON.stringify(team.bootstrap(readFileSync(admin))));}finally{team.close();}
    return;
  }
  const {KATA_TEAM_CERT:cert,KATA_TEAM_KEY:key,KATA_TEAM_CA:ca,KATA_TEAM_PORT:port='9443',KATA_TEAM_HOST:host='127.0.0.1'}=process.env;
  if(!cert||!key||!ca||!Number.isInteger(Number(port))||Number(port)<1||Number(port)>65535)throw Error('TEAM_TLS_CONFIG_REQUIRED');
  const server=createServer({cert:readFileSync(cert),key:readFileSync(key),ca:readFileSync(ca),minVersion:'TLSv1.3',
    requestCert:true,rejectUnauthorized:true,requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    const actor=req.socket.getPeerCertificate()?.fingerprint256;
    if(!req.socket.authorized||!actor||req.headers.origin||req.headers['sec-fetch-site'])return send(res,403,{error:'FORBIDDEN'});
    if(req.method!=='GET'&&req.method!=='POST')return send(res,405,{error:'METHOD_NOT_ALLOWED'});
    let body={};
    try{
      if(req.method==='POST'){
        if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(res,415,{error:'JSON_REQUIRED'});
        const chunks=[];let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>300000)return send(res,413,{error:'TOO_LARGE'});chunks.push(chunk);}
        body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!body||Array.isArray(body)||typeof body!=='object')throw Error('INVALID_INPUT');
      }
      send(res,200,team.handle(actor,req.method,req.url,body));
    }catch(error){
      const code=error.message;
      if(code==='FORBIDDEN')send(res,403,{error:code});
      else if(code==='NOT_FOUND')send(res,404,{error:code});
      else if(code==='STALE_REVIEW')send(res,409,{error:code});
      else if(['DRAFT_LIMIT','ACTIVE_LIMIT'].includes(code))send(res,429,{error:code});
      else send(res,400,{error:'REJECTED_REQUEST'});
    }
  });
  let done=false,active=null;
  async function poll(){
    if(done||active)return;
    active=team.runDue();
    try{await active;}catch{console.error('KATA_TEAM_RUN_FAILED');}finally{active=null;}
  }
  let timer;
  const shutdown=()=>{
    done=true;clearInterval(timer);
    server.close(async()=>{try{await active;}finally{team.close();}});
  };
  server.once('error',()=>{process.exitCode=1;console.error('KATA_TEAM_LISTEN_FAILED');shutdown();});
  server.listen(Number(port),host,()=>{
    console.log('KATA team API listening for authenticated TLS clients on port '+port);
    timer=setInterval(poll,30000);void poll();
  });
  process.once('SIGINT',shutdown);
  process.once('SIGTERM',shutdown);
}
main().catch(error=>{console.error('KATA_TEAM_ERROR '+(/^[A-Z_]+$/.test(error.message)?error.message:'START_FAILED'));process.exitCode=1;});

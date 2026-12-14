import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {request as httpRequest} from 'node:http';
import {once} from 'node:events';
import os from 'node:os';
import path from 'node:path';
import {createKataServer} from '../server.mjs';

function sendRequest(base,path,{method='GET',headers={},body}={}){
  return new Promise((resolve,reject)=>{
    const request=httpRequest(new URL(path,base),{method,headers},response=>{
      const chunks=[];
      response.on('data',chunk=>chunks.push(chunk));
      response.on('end',()=>resolve({status:response.statusCode,body:Buffer.concat(chunks).toString()}));
    });
    request.once('error',reject);
    if(body!==undefined)request.write(body);
    request.end();
  });
}

function withTimeout(promise,ms,message){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})])
    .finally(()=>clearTimeout(timer));
}

test('self-host server serves the local app and real free-only API contracts',async t=>{
  const distDir=await fs.mkdtemp(path.join(os.tmpdir(),'kata-self-host-'));
  const appHtml=await fs.readFile(new URL('../index.html',import.meta.url));
  await fs.writeFile(path.join(distDir,'index.html'),appHtml);
  const server=createKataServer({distDir,logger:{error(){}}});
  t.after(async()=>{
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await fs.rm(distDir,{recursive:true,force:true});
  });
  await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
  const address=server.address();
  const base=`http://127.0.0.1:${address.port}`;

  const page=await fetch(`${base}/research`);
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-security-policy'),/default-src 'self'/);
  const permissionsPolicy=page.headers.get('permissions-policy');
  assert.equal(permissionsPolicy,'camera=(), microphone=(), geolocation=()');
  const vercel=JSON.parse(await fs.readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  assert.equal(vercel.headers.flatMap(({headers})=>headers).find(({key})=>key==='Permissions-Policy')?.value,permissionsPolicy);
  assert.match(await page.text(),/KATA requires JavaScript/);

  const health=await fetch(`${base}/api/health`);
  assert.equal(health.status,200);
  assert.equal((await health.json()).ok,true);

  const sameOrigin=await sendRequest(base,'/api/health',{headers:{origin:base,'sec-fetch-site':'same-origin'}});
  assert.equal(sameOrigin.status,200);
  const localhostOrigin=`http://localhost:${address.port}`;
  const localhost=await sendRequest(base,'/api/health',{headers:{host:`localhost:${address.port}`,origin:localhostOrigin,'sec-fetch-site':'same-origin'}});
  assert.equal(localhost.status,200);
  const topLevel=await sendRequest(base,'/api/health',{headers:{'sec-fetch-site':'none'}});
  assert.equal(topLevel.status,200);
  const cliRequest=await sendRequest(base,'/api/triage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({works:[]})});
  assert.equal(cliRequest.status,200);

  const attackerHost=await sendRequest(base,'/api/triage',{method:'POST',headers:{host:`attacker.example:${address.port}`,'content-type':'application/json'},body:JSON.stringify({works:[]})});
  assert.equal(attackerHost.status,421);
  const attackerStaticHost=await sendRequest(base,'/',{headers:{host:`attacker.example:${address.port}`}});
  assert.equal(attackerStaticHost.status,421);
  const foreignOrigin=await sendRequest(base,'/api/triage',{method:'POST',headers:{origin:`http://attacker.example:${address.port}`,'content-type':'application/json'},body:JSON.stringify({works:[]})});
  assert.equal(foreignOrigin.status,403);
  const mismatchedLoopbackOrigin=await sendRequest(base,'/api/triage',{method:'POST',headers:{origin:`http://127.0.0.1:${address.port+1}`,'content-type':'application/json'},body:JSON.stringify({works:[]})});
  assert.equal(mismatchedLoopbackOrigin.status,403);
  const crossSite=await sendRequest(base,'/api/triage',{method:'POST',headers:{origin:base,'sec-fetch-site':'cross-site','content-type':'application/json'},body:JSON.stringify({works:[]})});
  assert.equal(crossSite.status,403);

  const pricing=await fetch(`${base}/api/pricing`);
  assert.equal(pricing.status,200);
  assert.deepEqual((await pricing.json()).plans.map(({id,priceInrMonthly})=>({id,priceInrMonthly})),[{id:'free',priceInrMonthly:0}]);

  const retired=await fetch(`${base}/api/readiness/commercial`);
  assert.equal(retired.status,410);
  assert.equal((await retired.json()).error.code,'ENDPOINT_RETIRED');

  const oldServices=await fetch(`${base}/services`);
  assert.equal(oldServices.status,404);

  const traversal=await fetch(`${base}/%2e%2e/server.mjs`);
  assert.equal(traversal.status,404);
});

test('self-host server aborts an in-flight provider request when its client disconnects',async()=>{
  const server=createKataServer({logger:{error(){}}});
  const previousFetch=globalThis.fetch;
  let providerSignal,startedResolve,abortedResolve,providerCalls=0;
  const providerStarted=new Promise(resolve=>{startedResolve=resolve;});
  const providerAborted=new Promise(resolve=>{abortedResolve=resolve;});
  globalThis.fetch=(_url,{signal}={})=>{
    providerCalls++;
    providerSignal=signal;
    if(providerCalls===1)return Promise.resolve(Response.json({results:[]}));
    startedResolve();
    return new Promise(resolve=>{
      const fallback=setTimeout(()=>resolve(Response.json({results:[]})),1500);
      const onAbort=()=>{
        clearTimeout(fallback);
        abortedResolve();
        resolve(Response.json({results:[]}));
      };
      if(signal.aborted)onAbort();
      else signal.addEventListener('abort',onAbort,{once:true});
    });
  };
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const completed=await sendRequest(base,'/api/search?query=complete-check');
    assert.equal(completed.status,200);
    assert.equal(providerSignal.aborted,false,'A normal request completion must not abort provider work.');
    const request=httpRequest(new URL('/api/search?query=disconnect-check',base));
    request.on('error',()=>{});
    request.end();
    await withTimeout(providerStarted,2000,'Provider request did not start.');
    assert.ok(providerSignal,'The provider transport must receive a signal.');
    request.destroy();
    await withTimeout(providerAborted,1000,'Client disconnect did not abort the provider request.');
    assert.equal(providerSignal.aborted,true);
  }finally{
    globalThis.fetch=previousFetch;
    server.closeAllConnections();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
  }
});

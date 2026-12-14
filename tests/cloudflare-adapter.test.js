import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {onRequest} from '../functions/api/[[path]].js';
const crossrefFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/crossref-large-language-models.json',import.meta.url),'utf8'));
const openAlexExactFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/openalex-large-language-models-doi.json',import.meta.url),'utf8'));
const crossrefExactFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/crossref-large-language-models-doi.json',import.meta.url),'utf8'));

const securityHeaders={
  'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'permissions-policy':'camera=(), microphone=(), geolocation=()',
  'referrer-policy':'strict-origin-when-cross-origin',
  'x-content-type-options':'nosniff',
  'x-frame-options':'DENY',
  'origin-agent-cluster':'?1',
  'strict-transport-security':'max-age=63072000; includeSubDomains; preload'
};

test('Pages build publishes API-only invocation routing and static security headers',()=>{
  const dist=new URL('../dist/',import.meta.url);
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('_routes.json',dist),'utf8')),{version:1,include:['/api/*'],exclude:[]});
  const headers=fs.readFileSync(new URL('_headers',dist),'utf8');
  for(const value of Object.values(securityHeaders))assert.ok(headers.includes(value));
  assert.ok(fs.statSync(new URL('index.html',dist)).isFile());
  assert.ok(fs.statSync(new URL('style.css',dist)).isFile());
});

test('Pages adapter preserves API routing, fetch response semantics and security headers',async()=>{
  const response=await onRequest({request:new Request('https://kata.example/api/health'),env:{}});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,service:'kata-webmcp',version:'3.0.0',apiVersion:'v2'});
  for(const[name,value]of Object.entries(securityHeaders))assert.equal(response.headers.get(name),value);
  const alias=await onRequest({request:new Request('https://kata.example/api/readiness/commercial'),env:{}});
  assert.equal(alias.status,410);
  const unknown=await onRequest({request:new Request('https://kata.example/api/not-a-route'),env:{}});
  assert.equal(unknown.status,404);
});

test('Pages adapter preserves methods, bounded malformed JSON rejection and MCP preflight',async()=>{
  const wrongMethod=await onRequest({request:new Request('https://kata.example/api/health',{method:'POST'}),env:{}});
  assert.equal(wrongMethod.status,405);
  assert.equal(wrongMethod.headers.get('allow'),'GET');
  const malformed=await onRequest({request:new Request('https://kata.example/api/compile',{method:'POST',headers:{'content-type':'application/json'},body:'{' }),env:{}});
  assert.equal(malformed.status,400);
  assert.equal((await malformed.json()).error.code,'INVALID_JSON');
  const mcpNoOrigin=await onRequest({request:new Request('https://kata.example/api/mcp',{method:'OPTIONS'}),env:{}});
  assert.equal(mcpNoOrigin.status,204);
  assert.equal(mcpNoOrigin.headers.get('cache-control'),null);
});

test('Pages search route selects Crossref and returns its source ID contract',async()=>{
  const originalFetch=globalThis.fetch;
  let requested;
  globalThis.fetch=async(url,options)=>{
    requested={url:new URL(url),signal:options.signal};
    return Response.json(crossrefFixture);
  };
  try{
    const response=await onRequest({request:new Request('https://kata.example/api/search?query=large%20language%20models&source=crossref&limit=4'),env:{}});
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(requested.url.pathname,'/v1/works');
    assert.equal(requested.url.searchParams.get('rows'),'4');
    assert.equal(requested.signal instanceof AbortSignal,true);
    assert.equal(body.meta.source,'crossref');
    assert.equal(body.works[0].id,`crossref:${crossrefFixture.message.items[0].DOI.toLowerCase()}`);
    assert.equal(body.works[0].crossrefId,crossrefFixture.message.items[0].DOI.toLowerCase());
    const invalid=await onRequest({request:new Request('https://kata.example/api/search?query=pages&source=unknown'),env:{}});
    assert.equal(invalid.status,400);
    assert.equal((await invalid.json()).error.code,'INVALID_SOURCE');
  }finally{globalThis.fetch=originalFetch;}
});

test('Pages search route combines provider records by DOI and keeps both source IDs',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    const host=new URL(url).hostname;
    if(host==='api.openalex.org')return Response.json(openAlexExactFixture);
    if(host==='api.crossref.org')return Response.json(crossrefExactFixture);
    throw new Error(`Unexpected provider host: ${host}`);
  };
  try{
    const doi='10.7551/mitpress/15517.003.0003';
    const response=await onRequest({request:new Request(`https://kata.example/api/search?query=${encodeURIComponent(doi)}&source=both&limit=5`),env:{}});
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.meta.source,'both');
    assert.equal(body.meta.partial,false);
    assert.equal(body.works.length,1);
    assert.ok(body.works[0].sources.every(source=>Number.isFinite(Date.parse(source.observedAt))));
    assert.deepEqual(body.works[0].sources.map(({provider,id})=>({provider,id})),[
      {provider:'openalex',id:'https://openalex.org/W4415627869'},
      {provider:'crossref',id:doi}
    ]);
  }finally{globalThis.fetch=originalFetch;}
});

test('MCP Pages bindings preserve the configured origin allowlist and bearer auth',async()=>{
  const request=new Request('https://kata.example/api/mcp',{method:'OPTIONS',headers:{Origin:'https://other.example'}});
  const denied=await onRequest({request,env:{MCP_ALLOWED_ORIGINS:'https://trusted.example'}});
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).error,'ORIGIN_NOT_ALLOWED');
  const input={method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'runtime-test',version:'1.0.0'}}})};
  const unauthorized=await onRequest({request:new Request('https://kata.example/api/mcp',input),env:{MCP_BEARER_TOKEN:'test-token'}});
  assert.equal(unauthorized.status,401);
  const authorized=await onRequest({request:new Request('https://kata.example/api/mcp',{...input,headers:{...input.headers,Authorization:'Bearer test-token'}}),env:{MCP_BEARER_TOKEN:'test-token'}});
  assert.equal(authorized.status,200);
  assert.equal(authorized.headers.get('www-authenticate'),null);
});

test('Pages request abort reaches the canonical MCP tool signal',async()=>{
  const originalFetch=globalThis.fetch,controller=new AbortController();
  let markStarted;
  const started=new Promise(resolve=>{markStarted=resolve;});
  globalThis.fetch=(_url,{signal})=>new Promise((_resolve,reject)=>{
    markStarted();
    signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true});
  });
  try{
    const version='2026-07-28';
    const request=new Request('https://kata.example/api/mcp',{method:'POST',signal:controller.signal,headers:{'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':version,'mcp-method':'tools/call','mcp-name':'kata_search_research'},body:JSON.stringify({jsonrpc:'2.0',id:90,method:'tools/call',params:{name:'kata_search_research',arguments:{query:'cancellation check'},_meta:{'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientCapabilities':{}}}})});
    const responsePromise=onRequest({request,env:{}});
    await started;
    controller.abort();
    const response=await responsePromise;
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.result.isError,true);
    assert.equal(body.result.structuredContent.error,'REQUEST_CANCELLED');
  }finally{globalThis.fetch=originalFetch;}
});

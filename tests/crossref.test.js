import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildCrossrefUrl,searchCrossref} from '../lib/server/crossref.js';
import {createToolRegistry} from '../lib/server/tools.js';
import searchHandler from '../api/search.js';

const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/crossref-large-language-models.json',import.meta.url),'utf8'));
const exactFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/crossref-large-language-models-doi.json',import.meta.url),'utf8'));
const items=fixture.message.items;
const exactDoi=exactFixture.message.DOI.toLowerCase();
function response(){return{statusCode:200,headers:{},body:null,status(code){this.statusCode=code;return this;},setHeader(name,value){this.headers[name.toLowerCase()]=value;},json(body){this.body=body;return this;}};}

test('Crossref builds a bounded v1 works query and optionally identifies the client',()=>{
 const url=buildCrossrefUrl('large language models',100);
 assert.equal(url.origin,'https://api.crossref.org');
 assert.equal(url.pathname,'/v1/works');
 assert.equal(url.searchParams.get('query.bibliographic'),'large language models');
 assert.equal(url.searchParams.get('rows'),'25');
 assert.equal(url.searchParams.has('mailto'),false);
 assert.throws(()=>buildCrossrefUrl(' '.repeat(2)),{message:'INVALID_QUERY'});
});

test('Crossref uses the exact Works endpoint for DOI-shaped queries and resolver URLs',async()=>{
 for(const query of [exactDoi,`doi:${exactDoi}`,`https://doi.org/${exactDoi}?source=search`,`https://dx.doi.org/${exactDoi}#record`]){
  const url=buildCrossrefUrl(query,5);
  assert.equal(url.pathname,`/v1/works/${exactDoi}`);
  assert.equal(url.searchParams.has('query.bibliographic'),false);
 }
 let requested;
 const result=await searchCrossref(`DOI: https://doi.org/${exactDoi}`,5,{fetchImpl:async url=>{requested=new URL(url);return Response.json(exactFixture);}});
 assert.equal(requested.pathname,`/v1/works/${exactDoi}`);
 assert.equal(result.meta.total,1);
 assert.equal(result.works.length,1);
 assert.equal(result.works[0].crossrefId,exactDoi);
 assert.equal(result.works[0].title,exactFixture.message.title[0]);
});

test('Crossref normalizes live record fields and namespaces source IDs',async()=>{
 let url,options;
 const result=await searchCrossref('large language models',3,{fetchImpl:async(u,o)=>{url=new URL(u);options=o;return Response.json(fixture);}});
 assert.equal(url.searchParams.get('rows'),'3');
 assert.ok(options.signal instanceof AbortSignal);
 assert.equal(result.works.length,items.length);
 assert.equal(result.meta.source,'crossref');
 assert.equal(result.meta.total,fixture.message['total-results']);
 assert.equal(result.works[0].id,`crossref:${items[0].DOI.toLowerCase()}`);
 assert.equal(result.works[0].crossrefId,items[0].DOI.toLowerCase());
 assert.equal(result.works[0].title,items[0].title[0]);
 assert.equal(result.works[0].year,items[0].published['date-parts'][0][0]);
 assert.equal(result.works[0].citations,items[0]['is-referenced-by-count']);
 assert.ok(result.works[1].authors.length>0);
});

test('Crossref handles an empty live result set without inventing a persistent ID',async()=>{
 const result=await searchCrossref('large language models',2,{fetchImpl:async()=>Response.json({message:{'total-results':0,items:[]}})});
 assert.deepEqual(result.works,[]);
 assert.equal(result.meta.total,0);
});

test('Crossref maps rate limits, malformed payloads, cancellation and deadlines explicitly',async()=>{
 await assert.rejects(searchCrossref('limited',1,{fetchImpl:async()=>new Response('',{status:429})}),{message:'UPSTREAM_RATE_LIMITED'});
 await assert.rejects(searchCrossref('invalid',1,{fetchImpl:async()=>Response.json({message:{items:{}}})}),{message:'UPSTREAM_INVALID_RESPONSE'});
 const controller=new AbortController();controller.abort();
 await assert.rejects(searchCrossref('cancelled',1,{signal:controller.signal,fetchImpl:async(_url,{signal})=>{assert.equal(signal.aborted,true);throw new Error('aborted');}}),{message:'REQUEST_CANCELLED'});
 await assert.rejects(searchCrossref('timeout',1,{timeoutMs:0,fetchImpl:async(_url,{signal})=>{await new Promise(resolve=>setTimeout(resolve,5));if(signal.aborted)throw new Error('aborted');return Response.json({message:{'total-results':0,items:[]}});}}),{message:'UPSTREAM_TIMEOUT'});
});

test('Crossref caps response bytes and maps body read timeout, cancellation and malformed JSON',async()=>{
 await assert.rejects(searchCrossref('large response',1,{fetchImpl:async()=>new Response('metadata',{headers:{'content-length':'1048577'}})}),{message:'UPSTREAM_RESPONSE_TOO_LARGE'});
 await assert.rejects(searchCrossref('malformed JSON',1,{fetchImpl:async()=>new Response('{')}),{message:'UPSTREAM_INVALID_RESPONSE'});
 const stalled=(_url,{signal})=>Promise.resolve(new Response(new ReadableStream({start(controller){signal.addEventListener('abort',()=>controller.error(new Error('aborted')),{once:true});}})));
 await assert.rejects(searchCrossref('body timeout',1,{timeoutMs:5,fetchImpl:stalled}),{message:'UPSTREAM_TIMEOUT'});
 const controller=new AbortController(),pending=searchCrossref('body cancellation',1,{signal:controller.signal,fetchImpl:stalled});
 setTimeout(()=>controller.abort(),5);
 await assert.rejects(pending,{message:'REQUEST_CANCELLED'});
});

test('Vercel search handler returns the same normalized Crossref source IDs as the Pages adapter',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json(fixture);
 try{
  const res=response();
  await searchHandler({method:'GET',url:'/api/search?query=large%20language%20models&source=crossref&limit=4',headers:{}},res);
  assert.equal(res.statusCode,200);
  assert.equal(res.body.meta.source,'crossref');
  assert.equal(res.body.works[0].id,`crossref:${items[0].DOI.toLowerCase()}`);
  assert.equal(res.body.works[0].crossrefId,items[0].DOI.toLowerCase());
 }finally{globalThis.fetch=originalFetch;}
});

test('canonical research tool can select Crossref and forwards cancellation',async()=>{
 let seen;
 const registry=createToolRegistry({crossref:async(query,limit,options)=>{seen={query,limit,options};return searchCrossref(query,limit,{...options,fetchImpl:async()=>Response.json(fixture)});}});
 const controller=new AbortController();
 const result=await registry.invoke('kata_search_research',{query:'large language models',limit:4,source:'crossref'},{signal:controller.signal});
 assert.equal(result.meta.source,'crossref');
 assert.equal(result.works[0].id,`crossref:${items[0].DOI.toLowerCase()}`);
 assert.equal(seen.query,'large language models');
 assert.equal(seen.limit,4);
 assert.equal(seen.options.signal,controller.signal);
});

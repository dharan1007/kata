import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import searchHandler from '../api/search.js';
import {createResearchSearch,mergeResearchWorks} from '../lib/server/research-search.js';
import {buildOpenAlexUrl,searchOpenAlex} from '../lib/server/openalex.js';
import {buildCrossrefUrl,searchCrossref} from '../lib/server/crossref.js';
import {createToolRegistry} from '../lib/server/tools.js';

const fixture=name=>JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`,import.meta.url),'utf8'));
const openAlexExact=fixture('openalex-large-language-models-doi.json');
const openAlexSearch=fixture('openalex-large-language-models-search.json');
const crossrefExact=fixture('crossref-large-language-models-doi.json');
const crossrefSearch=fixture('crossref-large-language-models.json');
const exactDoi='10.7551/mitpress/15517.003.0003';
const provider=(search,response)=> (query,limit,options={})=>search(query,limit,{...options,fetchImpl:async()=>Response.json(response)});
const capturedSearch=createResearchSearch({
 openAlex:provider(searchOpenAlex,openAlexExact),
 crossref:provider(searchCrossref,crossrefExact)
});

test('individual and merged results distinguish observation time from each provider record timestamp',async()=>{
 const captured=fixture('openalex-work-updated-date.json');
 const search=createResearchSearch({openAlex:provider(searchOpenAlex,captured),crossref:provider(searchCrossref,crossrefExact)});
 for(const mode of ['openalex','crossref','both']){
  const start=Date.now();
  const {works:[work]}=await search(exactDoi,1,mode);
  const finish=Date.now();
  assert.deepEqual(work.sources.map(s=>s.provider),mode==='both'?['openalex','crossref']:[mode]);
  for(const source of work.sources){
   const {observedAt,...upstream}=source;
   const observed=Date.parse(observedAt);
   assert.ok(observed>=start&&observed<=finish);
   if(source.provider==='openalex')assert.deepEqual(upstream,{provider:'openalex',id:captured.results[0].id,updatedAt:captured.results[0].updated_date});
   else assert.deepEqual(upstream,{provider:'crossref',id:exactDoi,indexedAt:crossrefExact.message.indexed['date-time'],depositedAt:crossrefExact.message.deposited['date-time'],indexVersion:crossrefExact.message.indexed.version});
  }
 }
 const {works:[older]}=await capturedSearch(exactDoi,1,'openalex');
 assert.equal(older.sources[0].updatedAt,null);
 assert.ok(buildOpenAlexUrl(exactDoi).searchParams.get('select').split(',').includes('updated_date'));
 for(const field of ['indexed','deposited'])assert.ok(buildCrossrefUrl('large language models').searchParams.get('select').split(',').includes(field));
});

test('provider bylines keep all supplied authors and retain OpenAlex affiliation identifiers through DOI grouping',async()=>{
 const captured=fixture('doi-legacy-identity.json');
 const raw=captured.openalex.results[0], query=captured.crossref.message.DOI;
 const find=createResearchSearch({
  openAlex:provider(searchOpenAlex,captured.openalex),
  crossref:provider(searchCrossref,captured.crossref)
 });
 for(const source of ['openalex','both']){
  const {works:[work]}=await find(query,1,source);
  assert.deepEqual(work.authors,raw.authorships.map(row=>row.author.display_name));
  assert.equal(work.openAlexAuthorsTruncated,null);
  assert.deepEqual(work.openAlexAuthorships.map(row=>row.authorId),raw.authorships.map(row=>row.author.id));
  assert.deepEqual(work.openAlexAuthorships[1].institutions,[{id:'https://openalex.org/I4210091332',ror:'https://ror.org/00fb7yx07'}]);
 }
 const {works:[work]}=await find(query,1,'crossref');
 assert.deepEqual(work.authors,captured.crossref.message.author.map(({given,family})=>[given,family].join(' ')));
 assert.ok(buildOpenAlexUrl(query,1).searchParams.get('select').split(',').includes('is_authors_truncated'));
});

function response(){return{statusCode:200,headers:{},body:null,status(code){this.statusCode=code;return this;},setHeader(name,value){this.headers[name.toLowerCase()]=value;},json(body){this.body=body;return this;}};}

test('combined DOI search groups only the matching DOI and retains both actual provider IDs',async()=>{
 const result=await capturedSearch(`https://doi.org/${exactDoi}?source=fixture`,5,'both');
 assert.equal(result.meta.source,'both');
 assert.equal(result.meta.partial,false);
 assert.deepEqual(result.meta.providers.openalex,{status:'available',count:1});
 assert.deepEqual(result.meta.providers.crossref,{status:'available',count:1,total:1});
 assert.equal(result.works.length,1);
 assert.equal(result.works[0].id,'W4415627869');
 assert.equal(result.works[0].doi,`https://doi.org/${exactDoi}`);
 assert.deepEqual(result.works[0].sources.map(({provider,id})=>({provider,id})),[
  {provider:'openalex',id:'https://openalex.org/W4415627869'},
  {provider:'crossref',id:exactDoi}
 ]);
 assert.equal(result.works[0].openAlexId,'https://openalex.org/W4415627869');
 assert.equal(result.works[0].crossrefId,exactDoi);
});

test('DOI grouping never merges different works solely because their titles look similar',async()=>{
 const openalex=await searchOpenAlex('large language models',2,{fetchImpl:async()=>Response.json(openAlexSearch)});
 const crossref=await searchCrossref('large language models',2,{fetchImpl:async()=>Response.json(crossrefSearch)});
 const merged=mergeResearchWorks(openalex.works,crossref.works);
 assert.equal(merged.length,4);
 assert.ok(merged.every(work=>work.sources.length===1));
 assert.equal(new Set(merged.map(work=>work.doi?.toLowerCase())).size,4);
});

test('combined search includes the bounded results from each provider when no DOI overlaps',async()=>{
 const search=createResearchSearch({
  openAlex:provider(searchOpenAlex,openAlexSearch),
  crossref:provider(searchCrossref,crossrefSearch)
 });
 const result=await search('large language models',2,'both');
 assert.equal(result.meta.count,4);
 assert.equal(result.meta.providers.openalex.count,2);
 assert.equal(result.meta.providers.crossref.count,2);
 assert.ok(result.works.every(work=>work.sources.length===1));
});

test('combined search returns partial results with explicit provider failure instead of hiding it',async()=>{
 const search=createResearchSearch({
  openAlex:provider(searchOpenAlex,openAlexExact),
  crossref:async()=>{throw new Error('UPSTREAM_RATE_LIMITED');}
 });
 const result=await search(exactDoi,5,'both');
 assert.equal(result.works.length,1);
 assert.equal(result.meta.partial,true);
 assert.deepEqual(result.meta.providers.openalex,{status:'available',count:1});
 assert.deepEqual(result.meta.providers.crossref,{status:'unavailable',code:'UPSTREAM_RATE_LIMITED'});
 assert.deepEqual(result.works[0].sources.map(({provider,id})=>({provider,id})),[{provider:'openalex',id:'https://openalex.org/W4415627869'}]);
});

test('Crossref exact DOI 404 is an available zero-result provider response',async()=>{
 const search=createResearchSearch({
  openAlex:async()=>({works:[],meta:{source:'openalex',count:0}}),
  crossref:async()=>searchCrossref(exactDoi,5,{fetchImpl:async()=>new Response('{}',{status:404})})
 });
 const result=await search(exactDoi,5,'both');
 assert.equal(result.meta.partial,false);
 assert.deepEqual(result.meta.providers.crossref,{status:'available',count:0,total:0});
 assert.equal(result.works.length,0);
});

test('combined search preserves each provider failure when both fail',async()=>{
 const search=createResearchSearch({
  openAlex:async()=>{throw new Error('UPSTREAM_TIMEOUT');},
  crossref:async()=>{const error=new Error('UPSTREAM_RATE_LIMITED');error.details={retryAfterSeconds:15};throw error;}
 });
 await assert.rejects(search('large language models',5,'both'),error=>{
  assert.equal(error.message,'UPSTREAM_UNAVAILABLE');
  assert.deepEqual(error.details.providers.openalex,{status:'unavailable',code:'UPSTREAM_TIMEOUT'});
  assert.deepEqual(error.details.providers.crossref,{status:'unavailable',code:'UPSTREAM_RATE_LIMITED',details:{retryAfterSeconds:15}});
  return true;
 });
});

test('combined search cancellation is not returned as successful partial data',async()=>{
 const waitForCancel=(_query,_limit,{signal})=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new Error('REQUEST_CANCELLED'));return;}
  signal.addEventListener('abort',()=>reject(new Error('REQUEST_CANCELLED')),{once:true});
 });
 const search=createResearchSearch({openAlex:waitForCancel,crossref:waitForCancel});
 const controller=new AbortController();
 const pending=search('large language models',5,'both',{signal:controller.signal});
 controller.abort();
 await assert.rejects(pending,{message:'REQUEST_CANCELLED'});
});

test('combined search reports an oversized OpenAlex response as partial',async()=>{
 const search=createResearchSearch({
  openAlex:(query,limit,options)=>searchOpenAlex(query,limit,{...options,fetchImpl:async()=>new Response('x'.repeat(1_048_577))}),
  crossref:provider(searchCrossref,crossrefExact)
 });
 const result=await search(exactDoi,5,'both');
 assert.equal(result.meta.partial,true);
 assert.deepEqual(result.meta.providers.openalex,{status:'unavailable',code:'UPSTREAM_RESPONSE_TOO_LARGE'});
 assert.equal(result.meta.providers.crossref.status,'available');
 assert.equal(result.works[0].crossrefId,exactDoi);
});

test('HTTP and canonical tool expose combined live-provider outcome contracts',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async url=>{
  const hostname=new URL(url).hostname;
  if(hostname==='api.openalex.org')return Response.json(openAlexExact);
  if(hostname==='api.crossref.org')return Response.json(crossrefExact);
  throw new Error(`Unexpected provider host: ${hostname}`);
 };
 try{
  const http=response();
  await searchHandler({method:'GET',url:`/api/search?query=${encodeURIComponent(exactDoi)}&source=both&limit=5`,headers:{}},http);
  assert.equal(http.statusCode,200);
  assert.equal(http.body.meta.source,'both');
  assert.equal(http.body.works.length,1);
  assert.equal(http.body.works[0].sources.length,2);
  const tool=await createToolRegistry().invoke('kata_search_research',{query:exactDoi,source:'both',limit:5});
  assert.equal(tool.meta.source,'both');
  const upstreamSources=work=>work.sources.map(({observedAt,...source})=>{
   assert.ok(Number.isFinite(Date.parse(observedAt)));
   return source;
  });
  assert.deepEqual(upstreamSources(tool.works[0]),upstreamSources(http.body.works[0]));
 }finally{globalThis.fetch=originalFetch;}
});

// Crossref's documented special-character example, also indexed by OpenAlex as W1981898289.
const legacyDoi='10.1002/(sici)1521-3951(199911)216:1<135::aid-pssb135>3.0.co;2-#';
const resolverUrl='https://doi.org/10.1002/(sici)1521-3951(199911)216:1%3C135::aid-pssb135%3E3.0.co;2-%23';

test('both exact search URLs preserve the legacy DOI name across resolver and bare input',()=>{
 for(const query of [legacyDoi, 'doi:'+legacyDoi, resolverUrl+'?from=search#metadata']){
  assert.equal(buildOpenAlexUrl(query).searchParams.get('filter'),'doi:'+legacyDoi);
  const crossref=buildCrossrefUrl(query);
  assert.equal(decodeURIComponent(crossref.pathname),'/v1/works/'+legacyDoi);
  assert.equal(crossref.search,'');
  assert.equal(crossref.hash,'');
 }
});

test('encoded resolver paths decode once and bare DOI percent sequences stay literal',()=>{
 const nested='https://doi.org/10.7551/mitpress%2F15517.003.0003';
 assert.equal(buildOpenAlexUrl(nested).searchParams.get('filter'),'doi:'+exactDoi);
 assert.equal(buildCrossrefUrl(nested).pathname,'/v1/works/'+exactDoi);
 const percentName=exactDoi+'%23';
 for(const input of [percentName,'https://doi.org/'+exactDoi+'%2523']){
  assert.equal(buildOpenAlexUrl(input).searchParams.get('filter'),'doi:'+percentName);
  assert.equal(decodeURIComponent(buildCrossrefUrl(input).pathname),'/v1/works/'+percentName);
 }
});

test('unescaped percent signs and dot segments cannot redirect an exact DOI lookup',()=>{
 const invalidEscape=exactDoi+'%';
 assert.equal(buildOpenAlexUrl('https://doi.org/'+invalidEscape).searchParams.get('filter'),'doi:'+invalidEscape);
 for(const value of [invalidEscape,exactDoi+'/../','10.7551/.']){
  const url=buildCrossrefUrl(value);
  assert.equal(decodeURIComponent(url.pathname),'/v1/works/'+value);
 }
});

test('both indexed copies of the legacy DOI retain their exact identity and working resolver link',async()=>{
 const captured=fixture('doi-legacy-identity.json');
 const oa=await searchOpenAlex(legacyDoi,1,{fetchImpl:async()=>Response.json(captured.openalex)});
 const cr=await searchCrossref(legacyDoi,1,{fetchImpl:async()=>Response.json(captured.crossref)});
 const merged=mergeResearchWorks(oa.works,cr.works);
 assert.equal(merged.length,1);
 assert.deepEqual(merged[0].sources,[oa.works[0].sources[0],cr.works[0].sources[0]]);
 for(const work of [oa.works[0],cr.works[0],merged[0]]){
  for(const value of [work.doi,work.url]){
   const url=new URL(value);
   assert.equal(decodeURIComponent(url.pathname),'/'+legacyDoi);
   assert.match(url.href,/%23$/);
  }
 }
});

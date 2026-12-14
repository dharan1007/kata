import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOpenAlexWorkTypes,OPENALEX_WORK_TYPES} from '../lib/shared/openalex-work-types.js';
import {assertResearchFilterProvenance} from '../lib/shared/research-filters.js';
import {buildOpenAlexUrl,searchOpenAlex} from '../lib/server/openalex.js';
import {createResearchSearch} from '../lib/server/research-search.js';
import {createToolRegistry,toolDefinitions} from '../lib/server/tools.js';
import searchApi from '../api/search.js';
import openapi from '../api/openapi.js';
import {createApp} from '../src/app.js';

const range={from:2020,to:2024};
const work={id:'https://openalex.org/W123',title:'Indexed research work',type:'dataset',publication_year:2022,cited_by_count:3,authorships:[]};

test('selected research filters require exact normalized response provenance while legacy unfiltered responses remain valid',()=>{
  const selected={yearRange:range,workTypes:['dataset','article']};
  assert.doesNotThrow(()=>assertResearchFilterProvenance({source:'openalex',filters:{publicationYear:range,workTypes:['article','dataset']}},'openalex',selected));
  assert.doesNotThrow(()=>assertResearchFilterProvenance({source:'openalex'},'openalex',{}));
  assert.doesNotThrow(()=>assertResearchFilterProvenance(undefined,'openalex',{}));

  for(const meta of [
    {source:'openalex'},
    {source:'openalex',filters:null},
    {source:'openalex',filters:[]},
    {source:'openalex',filters:'publicationYear'},
    {source:'openalex',filters:{publicationYear:range}},
    {source:'openalex',filters:{publicationYear:range,workTypes:['article']}},
    {source:'openalex',filters:{publicationYear:range,workTypes:['article','dataset','review']}},
    {source:'openalex',filters:{publicationYear:range,workTypes:['article','dataset'],extra:true}},
    {source:'crossref',filters:{publicationYear:range,workTypes:['article','dataset']}},
    {source:'openalex',filters:{publicationYear:{from:2020,to:2023},workTypes:['article','dataset']}},
    {source:'openalex',filters:{publicationYear:{from:'2020',to:2024},workTypes:['article','dataset']}},
    {source:'openalex',filters:{publicationYear:range,workTypes:'article'}},
    {source:'openalex',filters:{publicationYear:range,workTypes:['unknown']}}
  ]){
    assert.throws(()=>assertResearchFilterProvenance(meta,'openalex',selected),{message:'SEARCH_FILTER_PROVENANCE_MISMATCH'});
  }
  assert.throws(()=>assertResearchFilterProvenance({source:'openalex',filters:null},'openalex',{}),{message:'SEARCH_FILTER_PROVENANCE_MISMATCH'});
  assert.throws(()=>assertResearchFilterProvenance({source:'openalex',filters:{workTypes:['article']}},'openalex',{}),{message:'SEARCH_FILTER_PROVENANCE_MISMATCH'});
});

test('current OpenAlex vocabulary is shared and work-type input is canonicalized safely',()=>{
  assert.equal(OPENALEX_WORK_TYPES.length,25);
  assert.equal(new Set(OPENALEX_WORK_TYPES).size,OPENALEX_WORK_TYPES.length);
  assert.deepEqual(normalizeOpenAlexWorkTypes(['software','article']),['article','software']);
  assert.deepEqual(normalizeOpenAlexWorkTypes([]),[]);
  assert.deepEqual(normalizeOpenAlexWorkTypes(undefined),[]);
  for(const invalid of ['article',['article','article'],['unknown'],[null],Array(26).fill('article')]){
    assert.throws(()=>normalizeOpenAlexWorkTypes(invalid),{message:'INVALID_WORK_TYPES'});
  }
});

test('OpenAlex query composes year, DOI and OR work-type filters and selects result type',()=>{
  const text=buildOpenAlexUrl('climate change',8,range,['dataset','article']);
  assert.equal(text.searchParams.get('search'),'climate change');
  assert.equal(text.searchParams.get('filter'),'publication_year:2020-2024,type:article|dataset');
  assert.ok(text.searchParams.get('select').split(',').includes('type'));

  const doi=buildOpenAlexUrl('10.5555/example.1',5,range,['software']);
  assert.equal(doi.searchParams.has('search'),false);
  assert.equal(doi.searchParams.get('filter'),'doi:10.5555/example.1,publication_year:2020-2024,type:software');

  const empty=buildOpenAlexUrl('climate change',8,null,[]);
  assert.equal(empty.searchParams.has('filter'),false);
});

test('OpenAlex response retains the returned work type and exact applied-filter provenance',async()=>{
  let requestedUrl;
  const result=await searchOpenAlex('climate change',5,{
    yearRange:range,
    workTypes:['dataset','article'],
    retries:0,
    fetchImpl:async url=>{
      requestedUrl=new URL(url);
      return Response.json({results:[work]});
    }
  });
  assert.equal(requestedUrl.searchParams.get('filter'),'publication_year:2020-2024,type:article|dataset');
  assert.deepEqual(result.meta.filters,{publicationYear:range,workTypes:['article','dataset']});
  assert.equal(result.works[0].workType,'dataset');
});

test('service and canonical tool reject unsupported providers and malformed types before provider calls',async()=>{
  let openAlexCalls=0,crossrefCalls=0,received;
  const search=createResearchSearch({
    openAlex:async(_query,_limit,options)=>{openAlexCalls++;received=options;return{works:[],meta:{source:'openalex'}};},
    crossref:async()=>{crossrefCalls++;return{works:[],meta:{source:'crossref'}};}
  });
  await search('climate change',8,'openalex',{yearRange:range,workTypes:['dataset','article']});
  assert.deepEqual(received.workTypes,['article','dataset']);
  await assert.rejects(search('climate change',8,'crossref',{workTypes:['article']}),{message:'WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED'});
  await assert.rejects(search('climate change',8,'both',{workTypes:['article']}),{message:'WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED'});
  await assert.rejects(search('climate change',8,'openalex',{workTypes:['not-a-work-type']}),{message:'INVALID_WORK_TYPES'});
  assert.equal(openAlexCalls,1);
  assert.equal(crossrefCalls,0);

  const definition=toolDefinitions.find(item=>item.name==='kata_search_research');
  assert.deepEqual(definition.inputSchema.properties.workTypes.items.enum,OPENALEX_WORK_TYPES);
  let toolOptions;
  const registry=createToolRegistry({openAlex:async(_query,_limit,options)=>{toolOptions=options;return{works:[],meta:{source:'openalex'}};}});
  await registry.invoke('kata_search_research',{query:'climate change',source:'openalex',workTypes:['article','dataset']});
  assert.deepEqual(toolOptions.workTypes,['article','dataset']);
  await assert.rejects(registry.invoke('kata_search_research',{query:'climate change',source:'both',workTypes:['article']}),{message:'WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED'});
  await assert.rejects(registry.invoke('kata_search_research',{query:'climate change',source:'openalex',workTypes:['bad']}),{message:'INVALID_ARGUMENTS'});
});

function apiResponse(){return{statusCode:200,headers:{},body:null,status(value){this.statusCode=value;return this;},setHeader(name,value){this.headers[name.toLowerCase()]=value;},json(value){this.body=value;return this;},end(value){this.body=value;return this;}};}

test('/api/search accepts repeated workType values and rejects invalid or unsupported filters before I/O',async()=>{
  const previousFetch=globalThis.fetch;
  let providerCalls=0,requestedUrl;
  globalThis.fetch=async url=>{
    providerCalls++;
    requestedUrl=new URL(url);
    return Response.json({results:[work]});
  };
  try{
    const success=apiResponse();
    await searchApi({method:'GET',url:'/api/search?query=climate%20change&source=openalex&fromYear=2020&toYear=2024&workType=dataset&workType=article',headers:{}},success);
    assert.equal(success.statusCode,200);
    assert.equal(requestedUrl.searchParams.get('filter'),'publication_year:2020-2024,type:article|dataset');
    assert.deepEqual(success.body.meta.filters,{publicationYear:range,workTypes:['article','dataset']});
    assert.equal(success.body.works[0].workType,'dataset');
    for(const [url,code] of [
      ['/api/search?query=climate&source=openalex&workType=unknown','INVALID_WORK_TYPES'],
      ['/api/search?query=climate&source=openalex&workType=article&workType=article','INVALID_WORK_TYPES'],
      ['/api/search?query=climate&source=crossref&workType=article','WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED'],
      ['/api/search?query=climate&source=both&workType=article','WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED']
    ]){
      const rejected=apiResponse();
      await searchApi({method:'GET',url,headers:{}},rejected);
      assert.equal(rejected.statusCode,400,url);
      assert.equal(rejected.body.error.code,code,url);
    }
    assert.equal(providerCalls,1,'invalid requests must not call an upstream provider');
  }finally{
    globalThis.fetch=previousFetch;
  }
});

test('OpenAPI documents repeated workType query parameters and the canonical tool exposes the same vocabulary',async()=>{
  const response=apiResponse();
  await openapi({method:'GET',headers:{}},response);
  const parameters=response.body.paths['/api/search'].get.parameters;
  const byName=Object.fromEntries(parameters.map(parameter=>[parameter.name,parameter]));
  assert.equal(byName.workType.style,'form');
  assert.equal(byName.workType.explode,true);
  assert.deepEqual(byName.workType.schema.items.enum,OPENALEX_WORK_TYPES);
  assert.equal(response.statusCode,200);
});

test('research form submits accessible work-type selection and retains returned filter provenance',async()=>{
  const names=['window','location','history','localStorage','document','fetch','HTMLFormElement','FormData'];
  const previous=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const listeners=new Map();
  let app,searchUrl,stored,searchCalls=0;
  class FormElement{constructor(values={}){this.dataset={form:'search'};this.values=values;}}
  class FormValues{
    constructor(form){this.form=form;}
    get(name){return this.form.values[name]??null;}
    getAll(name){const value=this.form.values[name];return value==null?[]:Array.isArray(value)?value:[value];}
  }
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>stored??null,setItem(_key,value){stored=value;}},configurable:true});
    Object.defineProperty(globalThis,'location',{value:{pathname:'/research'},configurable:true});
    Object.defineProperty(globalThis,'history',{value:{pushState(){}},configurable:true});
    Object.defineProperty(globalThis,'window',{value:{addEventListener(){},removeEventListener(){},scrollTo(){}},configurable:true});
    Object.defineProperty(globalThis,'document',{value:{modelContext:{async registerTool(){}}},configurable:true});
    Object.defineProperty(globalThis,'HTMLFormElement',{value:FormElement,configurable:true});
    Object.defineProperty(globalThis,'FormData',{value:FormValues,configurable:true});
    Object.defineProperty(globalThis,'fetch',{value:async path=>{
      if(path==='/api/health')return Response.json({ok:true});
      if(path==='/api/capabilities')return Response.json({ok:true,capabilities:{tools:[]}});
      if(path.startsWith('/api/search?')){searchCalls++;
        searchUrl=new URL(path,'https://kata.local');
        return Response.json({ok:true,works:[{id:'W123',title:'Indexed research work',workType:'dataset',year:2022,citations:3,authors:[],sources:[]}],meta:{source:'openalex',count:1,filters:{publicationYear:range,workTypes:['article','dataset']}}});
      }
      throw new Error('Unexpected request: '+path);
    },configurable:true});
    const root={innerHTML:'',addEventListener(type,listener){listeners.set(type,listener);}};
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(root.innerHTML,/OpenAlex work types/);
    assert.match(root.innerHTML,/name=\"workType\" multiple/);
    assert.match(root.innerHTML,/work-type-help/);
    assert.match(root.innerHTML,/Some newer types may return few or no works/);
    await listeners.get('submit')({target:new FormElement({query:'climate change',limit:'8',source:'openalex',fromYear:'2020',toYear:'2024',workType:['article','dataset']}),preventDefault(){}});
    assert.deepEqual(searchUrl.searchParams.getAll('workType'),['article','dataset']);
    assert.match(root.innerHTML,/OpenAlex work types article, dataset/);
    assert.match(root.innerHTML,/>dataset</);
    assert.deepEqual(JSON.parse(stored).searchMeta.filters.workTypes,['article','dataset']);
    app.dispose();
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(root.innerHTML,/<option value="article" selected>/);
    assert.match(root.innerHTML,/<option value="dataset" selected>/);
    await listeners.get('submit')({target:new FormElement({query:'climate change',limit:'8',source:'both',workType:['article']}),preventDefault(){}});
    assert.equal(searchCalls,1,'unsupported provider filters must be rejected before the API call');
    assert.match(root.innerHTML,/role="alert"><b>Search not completed/);
    assert.match(root.innerHTML,/Work-type filtering currently supports OpenAlex only/);
    assert.match(root.innerHTML,/<option value="both" selected>/);
    assert.match(root.innerHTML,/Previous results/);
  }finally{
    app?.dispose();
    for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  }
});

test('research form rejects missing filter provenance without replacing previous search state',async()=>{
  const names=['window','location','history','localStorage','document','fetch','HTMLFormElement','FormData'];
  const previous=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const listeners=new Map();
  let app,stored,searchCalls=0;
  class FormElement{constructor(values={}){this.dataset={form:'search'};this.values=values;}}
  class FormValues{
    constructor(form){this.form=form;}
    get(name){return this.form.values[name]??null;}
    getAll(name){const value=this.form.values[name];return value==null?[]:Array.isArray(value)?value:[value];}
  }
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>stored??null,setItem(_key,value){stored=value;}},configurable:true});
    Object.defineProperty(globalThis,'location',{value:{pathname:'/research'},configurable:true});
    Object.defineProperty(globalThis,'history',{value:{pushState(){}},configurable:true});
    Object.defineProperty(globalThis,'window',{value:{addEventListener(){},removeEventListener(){},scrollTo(){}},configurable:true});
    Object.defineProperty(globalThis,'document',{value:{modelContext:{async registerTool(){}}},configurable:true});
    Object.defineProperty(globalThis,'HTMLFormElement',{value:FormElement,configurable:true});
    Object.defineProperty(globalThis,'FormData',{value:FormValues,configurable:true});
    Object.defineProperty(globalThis,'fetch',{value:async path=>{
      if(path==='/api/health')return Response.json({ok:true});
      if(path==='/api/capabilities')return Response.json({ok:true,capabilities:{tools:[]}});
      if(path.startsWith('/api/search?')){
        searchCalls++;
        return Response.json({ok:true,works:[],meta:{source:'openalex',count:0}});
      }
      throw new Error('Unexpected request: '+path);
    },configurable:true});
    const root={innerHTML:'',addEventListener(type,listener){listeners.set(type,listener);}};
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));
    await listeners.get('submit')({target:new FormElement({query:'climate change',limit:'8',source:'openalex'}),preventDefault(){}});
    assert.equal(searchCalls,1);
    assert.doesNotMatch(root.innerHTML,/Search not completed/,'legacy unfiltered metadata remains compatible');
    assert.equal(JSON.parse(stored).lastQuery,'climate change');

    await listeners.get('submit')({target:new FormElement({query:'filtered query',limit:'8',source:'openalex',fromYear:'2020',toYear:'2024',workType:['article']}),preventDefault(){}});
    assert.equal(searchCalls,2);
    assert.match(root.innerHTML,/The search server did not confirm the selected OpenAlex filters/);
    const saved=JSON.parse(stored);
    assert.equal(saved.lastQuery,'climate change');
    assert.deepEqual(saved.searchMeta,{source:'openalex',count:0,limit:8});
    assert.match(root.innerHTML,/value="filtered query"/);
    assert.match(root.innerHTML,/value="2020"/);
    assert.match(root.innerHTML,/value="2024"/);
    assert.match(root.innerHTML,/<option value="article" selected>/);
  }finally{
    app?.dispose();
    for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  }
});

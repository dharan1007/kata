import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOpenAlexUrl, searchOpenAlex} from '../lib/server/openalex.js';
import {createResearchSearch} from '../lib/server/research-search.js';
import {createToolRegistry, toolDefinitions} from '../lib/server/tools.js';
import searchApi from '../api/search.js';
import openapi from '../api/openapi.js';
import {createApp} from '../src/app.js';

const range={from:2020,to:2024};
const exactDoi='10.7551/mitpress/15517.003.0003';

test('OpenAlex year filter preserves no-filter requests and composes inclusive text and DOI filters',()=>{
  const noFilter=buildOpenAlexUrl('large language models',5);
  assert.equal(noFilter.searchParams.get('search'),'large language models');
  assert.equal(noFilter.searchParams.has('filter'),false);
  assert.equal(noFilter.searchParams.get('per-page'),'5');

  const text=buildOpenAlexUrl('large language models',5,range);
  assert.equal(text.searchParams.get('search'),'large language models');
  assert.equal(text.searchParams.get('filter'),'publication_year:2020-2024');

  const fullSupportedRange=buildOpenAlexUrl('large language models',5,{from:1,to:9999});
  assert.equal(fullSupportedRange.searchParams.get('filter'),'publication_year:1-9999');

  const doi=buildOpenAlexUrl(exactDoi,5,range);
  assert.equal(doi.searchParams.has('search'),false);
  assert.equal(doi.searchParams.get('filter'),`doi:${exactDoi},publication_year:2020-2024`);
});

test('OpenAlex rejects partial, reversed, non-integer and out-of-contract year ranges before fetch',async()=>{
  const invalid=[
    {from:2020},
    {from:2024,to:2020},
    {from:'2020',to:2024},
    {from:0,to:2024},
    {from:2020,to:10000},
    {from:9999,to:10000},
    [],
    {from:2020,to:2024,extra:true}
  ];
  let calls=0;
  for(const yearRange of invalid){
    await assert.rejects(searchOpenAlex('agents',5,{yearRange,fetchImpl:async()=>{calls++;return Response.json({results:[]});}}),{message:'INVALID_YEAR_RANGE'});
  }
  assert.equal(calls,0);
});

test('OpenAlex response reports the exact range sent to the provider',async()=>{
  let requestedUrl;
  const result=await searchOpenAlex('agents',2,{yearRange:range,fetchImpl:async url=>{
    requestedUrl=new URL(url);
    return Response.json({results:[{id:'https://openalex.org/W1',title:'Research result',publication_year:2022,cited_by_count:4,authorships:[]}]});
  }});
  assert.equal(requestedUrl.searchParams.get('filter'),'publication_year:2020-2024');
  assert.deepEqual(result.meta.filters,{publicationYear:range});
  assert.equal(result.works[0].year,2022);
});

test('search service and canonical tool reject unsupported providers and retain the year range',async()=>{
  let providerCalls=0,receivedRange;
  const service=createResearchSearch({
    openAlex:async(_query,_limit,options)=>{providerCalls++;receivedRange=options.yearRange;return{works:[],meta:{source:'openalex'}};},
    crossref:async()=>{providerCalls++;return{works:[],meta:{source:'crossref'}};}
  });
  await service('agents',5,'openalex',{yearRange:range});
  assert.deepEqual(receivedRange,range);
  await assert.rejects(service('agents',5,'crossref',{yearRange:range}),{message:'YEAR_FILTER_PROVIDER_UNSUPPORTED'});
  await assert.rejects(service('agents',5,'both',{yearRange:range}),{message:'YEAR_FILTER_PROVIDER_UNSUPPORTED'});
  assert.equal(providerCalls,1);

  const schema=toolDefinitions.find(tool=>tool.name==='kata_search_research').inputSchema;
  assert.equal(schema.properties.fromYear.minimum,1);
  assert.equal(schema.properties.fromYear.maximum,9999);
  assert.equal(schema.properties.toYear.maximum,9999);
  const registry=createToolRegistry({openAlex:async(_query,_limit,options)=>{receivedRange=options.yearRange;return{works:[],meta:{source:'openalex'}};}});
  await registry.invoke('kata_search_research',{query:'agents',source:'openalex',fromYear:2020,toYear:2024});
  assert.deepEqual(receivedRange,range);
  await registry.invoke('kata_search_research',{query:'agents',source:'openalex',fromYear:1,toYear:9999});
  assert.deepEqual(receivedRange,{from:1,to:9999});
  await assert.rejects(registry.invoke('kata_search_research',{query:'agents',fromYear:2020}),{message:'INVALID_YEAR_RANGE'});
  await assert.rejects(registry.invoke('kata_search_research',{query:'agents',source:'both',fromYear:2020,toYear:2024}),{message:'YEAR_FILTER_PROVIDER_UNSUPPORTED'});
});

function apiResponse(){return{statusCode:200,headers:{},body:null,status(value){this.statusCode=value;return this;},setHeader(name,value){this.headers[name.toLowerCase()]=value;},json(value){this.body=value;return this;},end(value){this.body=value;return this;}};}

test('/api/search validates both bounds before I/O and returns OpenAlex filter provenance',async()=>{
  const previousFetch=globalThis.fetch;
  let providerCalls=0,requestedUrl;
  globalThis.fetch=async url=>{
    providerCalls++;
    requestedUrl=new URL(url);
    return Response.json({results:[{id:'https://openalex.org/W2',title:'Filtered result',publication_year:2021,cited_by_count:3,authorships:[]}]});
  };
  try{
    const success=apiResponse();
    await searchApi({method:'GET',url:'/api/search?query=agents&limit=5&source=openalex&fromYear=2020&toYear=2024',headers:{}},success);
    assert.equal(success.statusCode,200);
    assert.equal(requestedUrl.searchParams.get('filter'),'publication_year:2020-2024');
    assert.deepEqual(success.body.meta.filters,{publicationYear:range});
    assert.equal(providerCalls,1);

    for(const [query,code] of [
      ['/api/search?query=agents&fromYear=2020','INVALID_YEAR_RANGE'],
      ['/api/search?query=agents&fromYear=2024&toYear=2020','INVALID_YEAR_RANGE'],
      ['/api/search?query=agents&fromYear=0&toYear=9999','INVALID_YEAR_RANGE'],
      ['/api/search?query=agents&fromYear=1&toYear=10000','INVALID_YEAR_RANGE'],
      ['/api/search?query=agents&fromYear=2020.5&toYear=2024','INVALID_YEAR_RANGE'],
      ['/api/search?query=agents&source=both&fromYear=2020&toYear=2024','YEAR_FILTER_PROVIDER_UNSUPPORTED']
    ]){
      const rejected=apiResponse();
      await searchApi({method:'GET',url:query,headers:{}},rejected);
      assert.equal(rejected.statusCode,400,query);
      assert.equal(rejected.body.error.code,code,query);
    }
    assert.equal(providerCalls,1,'invalid requests must not call OpenAlex');
  }finally{
    globalThis.fetch=previousFetch;
  }
});

test('/api/openapi documents the year range and its provider boundary',async()=>{
  const response=apiResponse();
  await openapi({method:'GET',headers:{}},response);
  const parameters=response.body.paths['/api/search'].get.parameters;
  const byName=Object.fromEntries(parameters.map(parameter=>[parameter.name,parameter]));
  assert.equal(byName.fromYear.schema.minimum,1);
  assert.equal(byName.fromYear.schema.maximum,9999);
  assert.match(byName.fromYear.description,/with toYear and source=openalex/);
  assert.equal(byName.toYear.schema.maximum,9999);
  assert.equal(response.statusCode,200);
});

test('research form submits labelled OpenAlex year bounds and displays applied provenance',async()=>{
  const globalNames=['window','location','history','localStorage','document','fetch','HTMLFormElement','FormData'];
  const previous=new Map(globalNames.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const listeners=new Map();
  let app,searchUrl;
  class FormElement{constructor(values={}){this.dataset={form:'search'};this.values=values;}}
  class FormValues{constructor(form){this.form=form;}get(name){return this.form.values[name]??null;}getAll(name){const value=this.form.values[name];return value==null?[]:Array.isArray(value)?value:[value];}}
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null,setItem(){}},configurable:true});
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
        searchUrl=new URL(path,'https://kata.local');
        return Response.json({ok:true,works:[],meta:{source:'openalex',count:0,filters:{publicationYear:range}}});
      }
      throw new Error(`Unexpected request: ${path}`);
    },configurable:true});
    const root={innerHTML:'',addEventListener(type,listener){listeners.set(type,listener);}};
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));
    assert.match(root.innerHTML,/Publication year range \(OpenAlex only\)/);
    assert.match(root.innerHTML,/name="fromYear"/);
    assert.match(root.innerHTML,/name="toYear"/);
    assert.match(root.innerHTML,/name="fromYear" type="number" min="1" max="9999"/);

    await listeners.get('submit')({target:new FormElement({query:'agents',limit:'5',source:'openalex',fromYear:'2020',toYear:'2024'}),preventDefault(){}});
    assert.equal(searchUrl.searchParams.get('fromYear'),'2020');
    assert.equal(searchUrl.searchParams.get('toYear'),'2024');
    assert.match(root.innerHTML,/OpenAlex publication years 2020–2024 inclusive/);
  }finally{
    app?.dispose();
    for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  }
});

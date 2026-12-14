import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createApp} from '../src/app.js';
import {createResearchSearch} from '../lib/server/research-search.js';
import {searchOpenAlex} from '../lib/server/openalex.js';

const openAlexFixture=JSON.parse(fs.readFileSync(new URL('./fixtures/openalex-large-language-models-doi.json',import.meta.url),'utf8'));
const exactDoi='10.7551/mitpress/15517.003.0003';
const partialSearch=createResearchSearch({
 openAlex:(query,limit,options)=>searchOpenAlex(query,limit,{...options,fetchImpl:async()=>Response.json(openAlexFixture)}),
 crossref:async()=>{throw new Error('UPSTREAM_RATE_LIMITED');}
});

function jsonResponse(body){return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});}

test('partial combined search shows source IDs and does not trigger AFTER_SEARCH automation',async()=>{
 const previous=new Map(['window','location','history','localStorage','document','fetch','HTMLFormElement','FormData'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 const listeners=new Map();let app,invocations=0;
 const savedState={
  workspace:{version:1,knownWorks:{},savedWorks:{},runs:{},activity:[]},
  results:[],automations:[{id:'auto-1',name:'After search',enabled:true,trigger:'AFTER_SEARCH'}],programs:[],activity:[],demos:{A:[],B:[]}
 };
 class FormElement{constructor(){this.dataset={form:'search'};this.values={query:exactDoi,limit:'5',source:'both'};}}
 class FormValues{constructor(form){this.form=form;}get(name){return this.form.values[name]??null;}getAll(name){const value=this.form.values[name];return value==null?[]:Array.isArray(value)?value:[value];}}
 try{
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>JSON.stringify(savedState),setItem(){}},configurable:true});
  Object.defineProperty(globalThis,'location',{value:{pathname:'/research'},configurable:true});
  Object.defineProperty(globalThis,'history',{value:{pushState(){}},configurable:true});
  Object.defineProperty(globalThis,'window',{value:{addEventListener(){},removeEventListener(){},scrollTo(){}},configurable:true});
  Object.defineProperty(globalThis,'HTMLFormElement',{value:FormElement,configurable:true});
  Object.defineProperty(globalThis,'FormData',{value:FormValues,configurable:true});
  Object.defineProperty(globalThis,'document',{value:{modelContext:{async registerTool(){}}},configurable:true});
  Object.defineProperty(globalThis,'fetch',{value:async path=>{
   if(path==='/api/health')return jsonResponse({ok:true});
   if(path==='/api/capabilities')return jsonResponse({ok:true,capabilities:{tools:[]}});
   if(path.startsWith('/api/search?'))return jsonResponse({ok:true,...await partialSearch(exactDoi,5,'both')});
   if(path==='/api/invoke'){invocations++;return jsonResponse({ok:false,error:{code:'UNEXPECTED_AUTOMATION'}},500);}
   throw new Error(`Unexpected request: ${path}`);
  },configurable:true});
  const root={innerHTML:'',addEventListener(type,listener){listeners.set(type,listener);}};
  app=createApp(root);
  await new Promise(resolve=>setImmediate(resolve));
  await listeners.get('submit')({target:new FormElement(),preventDefault(){}});
  assert.equal(invocations,0);
  assert.match(root.innerHTML,/Partial results/);
  assert.match(root.innerHTML,/Crossref: Research source rate limit reached/);
  assert.match(root.innerHTML,/AFTER_SEARCH automations were not run/);
  assert.match(root.innerHTML,/Source records \(1\)/);
  assert.match(root.innerHTML,/Observed by KATA: \d{4}-\d{2}-\d{2}T/);
  assert.match(root.innerHTML,/https:\/\/openalex\.org\/W4415627869/);
 }finally{
  app?.dispose();
  for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
 }
});

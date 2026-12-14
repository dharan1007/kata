import test from 'node:test';
import assert from 'node:assert/strict';
import {compileAuthorizedTabApiTools} from '../extension/service-worker.js';

const DOCUMENT={
  openapi:'3.1.0',info:{title:'Tab API',version:'1'},servers:[{url:'/api'}],
  paths:{'/items/{id}':{get:{operationId:'getItem',parameters:[{name:'id',in:'path',required:true,schema:{type:'string'}}],responses:{'200':{description:'ok'}}}}}
};

function chromeApi({catalogs=[]}={}){return{scripting:{async executeScript(options){
  assert.equal(options.world,'MAIN');assert.deepEqual(options.target,{tabId:9});
  return[{result:{environment:{api:'documented'},runtime:{origin:'https://app.test',declaredApiDescriptions:catalogs.length?[]:['https://app.test/openapi.json'],declaredApiCatalogs:catalogs,declaredApiCatalogsTruncated:false},evidence:[{code:'API_DESCRIPTION_DECLARED'}]}}];
}}};}

function response(body,{url='https://app.test/openapi.json',contentType='application/json'}={}){return{ok:true,status:200,url,headers:{get(name){return name.toLowerCase()==='content-type'?contentType:null;}},async text(){return JSON.stringify(body);}};}

test('active-tab bridge compiles declared API into local preview-only agent tools without executing operations or contacting KATA',async()=>{
  const calls=[];
  const result=await compileAuthorizedTabApiTools({id:9,url:'https://app.test/account?private=yes'},{includeWellKnownCatalog:false},{chromeApi:chromeApi(),fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return response(DOCUMENT);}});
  assert.equal(result.ok,true);
  assert.equal(result.compilation.executesOperations,false);
  assert.equal(result.compilation.tools[0].name,'getItem');
  assert.equal(result.compilation.tools[0].execution.mode,'preview-only');
  assert.equal(result.compilation.tools[0].execution.urlTemplate,'https://app.test/api/items/{id}');
  assert.deepEqual(calls.map(x=>x.url),['https://app.test/openapi.json']);
  assert.equal(calls[0].options.credentials,'same-origin');
  assert.ok(!calls.some(x=>x.options?.method==='POST'));
});

test('active-tab API compilation uses document-declared API catalogs before the well-known fallback',async()=>{
  const calls=[],catalog={linkset:[{anchor:'https://app.test/','service-desc':[{href:'/openapi.json'}]}]};
  const result=await compileAuthorizedTabApiTools({id:9,url:'https://app.test/account'},{includeWellKnownCatalog:true},{chromeApi:chromeApi({catalogs:['https://app.test/custom/catalog.json']}),fetchImpl:async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url)==='https://app.test/custom/catalog.json')return response(catalog,{url:String(url),contentType:'application/linkset+json'});
    if(String(url)==='https://app.test/openapi.json')return response(DOCUMENT,{url:String(url)});
    throw new Error(`Unexpected API discovery request: ${url}`);
  }});
  assert.equal(result.ok,true);
  assert.deepEqual(calls.map(call=>call.url),['https://app.test/custom/catalog.json','https://app.test/openapi.json']);
  assert.ok(result.discovery.evidence.some(item=>item.code==='API_CATALOG_DISCOVERED'&&item.discoverySource==='document-link'));
});

test('active-tab API compilation rejects non-http pages before injection or network access',async()=>{
  let injected=false,fetched=false;
  await assert.rejects(()=>compileAuthorizedTabApiTools({id:9,url:'chrome://settings'}, {},{chromeApi:{scripting:{async executeScript(){injected=true;}}},fetchImpl:async()=>{fetched=true;}}),/HTTP\(S\)/);
  assert.equal(injected,false);assert.equal(fetched,false);
});

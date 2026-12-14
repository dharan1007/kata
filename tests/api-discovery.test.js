import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverBrowserApis} from '../src/api-discovery.js';
import {compileOpenApiCandidates} from '../src/api-adapter.js';
import {buildAuthorizedExecutionPreview,classifyApiResponseContract} from '../src/api-execution.js';

function response({url='https://app.test/openapi.json',status=200,contentType='application/json',body='{}'}={}){
  return{
    ok:status>=200&&status<300,status,url,
    headers:{get(name){return name.toLowerCase()==='content-type'?contentType:null;}},
    async text(){return body;}
  };
}

const OPENAPI={
  openapi:'3.2.0',
  info:{title:'Example API',version:'1.0.0'},
  servers:[{url:'https://api.example.test/v1'}],
  security:[{oauth:['read']}],
  components:{securitySchemes:{oauth:{type:'oauth2',flows:{authorizationCode:{authorizationUrl:'https://auth.example.test/authorize',tokenUrl:'https://auth.example.test/token',scopes:{read:'Read'}}}},apiKey:{type:'apiKey',in:'header',name:'X-API-Key'}}},
  paths:{
    '/events':{get:{operationId:'listEvents',summary:'List events',tags:['events'],responses:{'200':{content:{'text/event-stream':{schema:{type:'string'}}}}}}},
    '/items':{post:{operationId:'createItem',security:[{apiKey:[]}],responses:{'201':{content:{'application/json':{schema:{type:'object'}}}}}}}
  }
};

test('discovers declared same-origin OpenAPI and extracts bounded operations, auth and streaming metadata',async()=>{
  const calls=[];
  const fetch=async(url,options)=>{calls.push({url:String(url),options});return response({body:JSON.stringify(OPENAPI)});};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false,maxDescriptions:3},{origin:'https://app.test',fetch});
  assert.equal(calls.length,1);
  assert.equal(calls[0].options.credentials,'same-origin');
  assert.equal(calls[0].options.mode,'cors');
  assert.equal(result.descriptions.length,1);
  assert.equal(result.descriptions[0].openapi,'3.2.0');
  assert.equal(result.descriptions[0].title,'Example API');
  assert.deepEqual(result.descriptions[0].servers,['https://api.example.test/v1']);
  assert.equal(result.operations.length,2);
  assert.deepEqual(result.operations.find(x=>x.operationId==='listEvents').streamingMedia,['text/event-stream']);
  assert.deepEqual(result.operations.find(x=>x.operationId==='createItem').security,['apiKey']);
  assert.deepEqual(result.securitySchemes.map(x=>[x.name,x.type]),[['apiKey','apiKey'],['oauth','oauth2']]);
  assert.deepEqual(result.environmentPatch,{api:'documented'});
});

test('carries bounded OpenAPI response contracts into preview and classifies status, media and JSON body',async()=>{
  const document={openapi:'3.1.0',info:{title:'Response contract',version:'1'},servers:[{url:'/api'}],paths:{'/items':{get:{operationId:'getItems',responses:{'200':{content:{'application/json':{schema:{type:'object',required:['items'],properties:{items:{type:'array',items:{type:'string'}}}}}}},'4XX':{description:'client failure'}}}}}};
  const discovery=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(document)})});
  const candidate=compileOpenApiCandidates(discovery).tools[0];
  const preview=buildAuthorizedExecutionPreview(candidate,{},'https://app.test');
  assert.equal(preview.responseContracts[0].status,'200');
  assert.equal(classifyApiResponseContract({status:200,contentType:'application/json; charset=utf-8',bodyText:'{"items":["a"]}'},preview.responseContracts).status,'valid');
  assert.equal(classifyApiResponseContract({status:200,contentType:'application/json',bodyText:'{"items":[1]}'},preview.responseContracts).status,'schema_mismatch');
  assert.equal(classifyApiResponseContract({status:200,contentType:'text/plain',bodyText:'ok'},preview.responseContracts).status,'media_mismatch');
  assert.equal(classifyApiResponseContract({status:200,contentType:'application/json',bodyText:'null'},[{status:'200',media:[{type:'application/json',schema:false}]}]).status,'schema_mismatch');
  const unsupported=classifyApiResponseContract({status:200,contentType:'application/json',bodyText:'{}'},[{status:'200',media:[{type:'application/json',schema:{type:'object',not:{required:['secret']}}}]}]);
  assert.equal(unsupported.status,'unresolved');
  assert.equal(unsupported.bodyValid,null);
  assert.equal(unsupported.unresolved,true);
  assert.equal(classifyApiResponseContract({status:404,contentType:'application/json',bodyText:'{}'},preview.responseContracts).matchedStatus,'4XX');
  assert.equal(classifyApiResponseContract({status:200,contentType:'application/json',bodyText:'{"items":',truncated:true},preview.responseContracts).status,'body_unavailable');
});

test('resolves bounded local security-scheme references without changing AND/OR requirements',async()=>{
  const document={openapi:'3.2.0',info:{title:'Referenced auth',version:'1'},servers:[{url:'/api'}],components:{securitySchemes:{
    BearerAlias:{$ref:'#/components/securitySchemes/Bearer'},Bearer:{$ref:'#/components/securitySchemes/BearerTarget'},BearerTarget:{type:'http',scheme:'bearer'},
    Key:{$ref:'#/components/securitySchemes/KeyTarget'},KeyTarget:{type:'apiKey',in:'header',name:'X-Key'},
    OAuth:{$ref:'#/components/securitySchemes/OAuthTarget'},OAuthTarget:{type:'oauth2',flows:{authorizationCode:{authorizationUrl:'https://auth.test/authorize',tokenUrl:'https://auth.test/token',scopes:{read:'Read'}}}},
    OIDC:{$ref:'#/components/securitySchemes/OIDCTarget'},OIDCTarget:{type:'openIdConnect',openIdConnectUrl:'https://auth.test/.well-known/openid-configuration'}
  }},paths:{'/private':{get:{operationId:'private',security:[{BearerAlias:['read'],Key:[]},{OAuth:['write']},{OIDC:[]}],responses:{'200':{description:'ok'}}}}}};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(document)})});
  const operation=result.operations[0],schemes=new Map(operation.securitySchemes.map(scheme=>[scheme.name,scheme]));
  assert.deepEqual(operation.securityRequirements,[[{name:'BearerAlias',scopes:['read']},{name:'Key',scopes:[]}],[{name:'OAuth',scopes:['write']}],[{name:'OIDC',scopes:[]}]]);
  assert.deepEqual([schemes.get('BearerAlias').type,schemes.get('BearerAlias').scheme,schemes.get('Key').type,schemes.get('Key').in,schemes.get('Key').parameterName,schemes.get('OAuth').oauthFlows,schemes.get('OIDC').type],['http','bearer','apiKey','header','X-Key',['authorizationCode'],'openIdConnect']);
});

test('marks malformed, missing, cyclic, over-depth and unsupported-sibling security refs unresolved and blocks execution',async()=>{
  const document={openapi:'3.1.0',info:{title:'Unresolved auth',version:'1'},servers:[{url:'/api'}],components:{securitySchemes:{
    Missing:{$ref:'#/components/securitySchemes/Absent'},CycleA:{$ref:'#/components/securitySchemes/CycleB'},CycleB:{$ref:'#/components/securitySchemes/CycleA'},
    Deep0:{$ref:'#/components/securitySchemes/Deep1'},Deep1:{$ref:'#/components/securitySchemes/Deep2'},Deep2:{$ref:'#/components/securitySchemes/Deep3'},Deep3:{$ref:'#/components/securitySchemes/Deep4'},Deep4:{$ref:'#/components/securitySchemes/Deep5'},Deep5:{$ref:'#/components/securitySchemes/Deep6'},Deep6:{$ref:'#/components/securitySchemes/Deep7'},Deep7:{$ref:'#/components/securitySchemes/Deep8'},Deep8:{$ref:'#/components/securitySchemes/Deep9'},Deep9:{type:'http',scheme:'bearer'},
    BadPointer:{$ref:'#/components/securitySchemes/No%ZZ'},BadSibling:{$ref:'#/components/securitySchemes/Good',type:'http'},Good:{type:'http',scheme:'bearer'}
  }},paths:{'/private':{get:{operationId:'private',security:[{Missing:[]}],responses:{'200':{description:'ok'}}}},'/anonymous':{get:{operationId:'anonymous',security:[{Missing:[]},{}],responses:{'200':{description:'ok'}}}}}};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(document)})});
  const schemes=new Map(result.securitySchemes.map(scheme=>[scheme.name,scheme]));
  for(const name of ['Missing','CycleA','Deep0','BadPointer','BadSibling'])assert.equal(schemes.get(name).type,'unresolved',name);
  assert.equal(schemes.get('Good').type,'http');
  const compiled=compileOpenApiCandidates(result);
  const privateCandidate=compiled.tools.find(tool=>tool.name==='private');
  assert.ok(privateCandidate,'unknown but authenticated operations remain inspectable as candidates');
  assert.equal(buildAuthorizedExecutionPreview(privateCandidate,{},'https://app.test').blockedReason,'authorization_setup_required');
  const anonymousCandidate=compiled.tools.find(tool=>tool.name==='anonymous');
  assert.ok(anonymousCandidate);
  assert.equal(buildAuthorizedExecutionPreview(anonymousCandidate,{},'https://app.test').readyToExecute,true,'an explicit empty security requirement remains an anonymous OR alternative');
});

test('applies OpenAPI 3.0 Reference Object sibling behavior when resolving security schemes',async()=>{
  const document={openapi:'3.0.3',info:{title:'Legacy ref',version:'1'},servers:[{url:'/api'}],components:{securitySchemes:{Alias:{$ref:'#/components/securitySchemes/Bearer',type:'ignored-sibling'},Bearer:{type:'http',scheme:'bearer'}}},paths:{'/private':{get:{operationId:'private',security:[{Alias:[]}],responses:{'200':{description:'ok'}}}}}};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(document)})});
  assert.equal(result.operations[0].securitySchemes[0].type,'http');
  assert.equal(result.operations[0].securitySchemes[0].scheme,'bearer');
});

test('inventories OpenAPI 3.2 additionalOperations instead of silently dropping custom HTTP methods',async()=>{
  const document=structuredClone(OPENAPI);
  document.paths['/items'].additionalOperations={COPY:{operationId:'copyItem',summary:'Copy item',security:[{apiKey:[]}],responses:{'200':{content:{'application/json':{}}}}}};
  const fetch=async()=>response({body:JSON.stringify(document)});
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch});
  const operation=result.operations.find(x=>x.operationId==='copyItem');
  assert.ok(operation,'missing OAS 3.2 additional operation');
  assert.equal(operation.method,'COPY');
  assert.equal(operation.path,'/items');
  assert.deepEqual(operation.security,['apiKey']);
});

test('treats QUERY as a standard Path Item operation only for OpenAPI 3.2',async()=>{
  const modern=structuredClone(OPENAPI);
  modern.paths['/search']={query:{operationId:'queryItems',responses:{'200':{content:{'application/json':{}}}}}};
  const modernResult=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(modern)})});
  assert.equal(modernResult.operations.find(x=>x.operationId==='queryItems')?.method,'QUERY');

  const legacy=structuredClone(modern);legacy.openapi='3.1.1';
  const legacyResult=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(legacy)})});
  assert.equal(legacyResult.operations.some(x=>x.operationId==='queryItems'),false,'OAS 3.1 must not treat a raw query field as a standard operation');
});

test('supports the registered x-oai-additionalOperations compatibility extension before OpenAPI 3.2',async()=>{
  const document=structuredClone(OPENAPI);document.openapi='3.1.1';
  document.paths['/search']={'x-oai-additionalOperations':{QUERY:{operationId:'queryItems',responses:{'200':{content:{'application/json':{}}}}},POLL:{operationId:'pollItems',responses:{'200':{content:{'application/json':{}}}}}}};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch:async()=>response({body:JSON.stringify(document)})});
  assert.equal(result.operations.find(x=>x.operationId==='queryItems')?.method,'QUERY');
  assert.equal(result.operations.find(x=>x.operationId==='pollItems')?.method,'POLL');
});

test('uses omitted credentials for cross-origin descriptions and reports browser fetch failures without bypassing them',async()=>{
  const calls=[];
  const fetch=async(url,options)=>{calls.push({url:String(url),options});throw new TypeError('Failed to fetch');};
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://docs.vendor.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch});
  assert.equal(calls[0].options.credentials,'omit');
  assert.equal(calls[0].options.mode,'cors');
  assert.equal(result.descriptions.length,0);
  assert.equal(result.resources[0].status,'fetch_blocked_or_failed');
  assert.equal(result.environmentPatch.api,undefined);
  assert.ok(result.evidence.some(x=>x.code==='API_DESCRIPTION_FETCH_FAILED'));
});

test('discovers RFC 9727 description, endpoint and nested-catalog evidence without crawling endpoint or nested-catalog targets',async()=>{
  const calls=[];
  const catalog={linkset:[
    {anchor:'https://publisher.test/api/foo','service-desc':[{href:'/openapi.json'},{href:'https://docs.vendor.test/api.json'}],item:[{href:'https://api.publisher.test/foo'}]},
    {anchor:'https://publisher.test/.well-known/api-catalog','api-catalog':[{href:'https://publisher.test/iot/api-catalog'}]}
  ]};
  const fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url).endsWith('/.well-known/api-catalog'))return response({url:'https://publisher.test/catalog.json',contentType:'application/linkset+json',body:JSON.stringify(catalog)});
    return response({url:String(url),body:JSON.stringify(OPENAPI)});
  };
  const result=await discoverBrowserApis({declaredApiDescriptions:[],includeWellKnownCatalog:true,maxDescriptions:4},{origin:'https://app.test',fetch});
  assert.equal(calls[0].url,'https://app.test/.well-known/api-catalog');
  assert.equal(calls[0].options.credentials,'same-origin');
  assert.equal(calls[0].options.mode,'cors');
  assert.equal(result.catalog.status,'ok');
  assert.equal(result.catalog.finalUrl,'https://publisher.test/catalog.json');
  assert.ok(result.sources.includes('https://publisher.test/openapi.json'));
  assert.ok(result.sources.includes('https://docs.vendor.test/api.json'));
  assert.deepEqual(result.catalog.apiEndpoints,['https://api.publisher.test/foo']);
  assert.deepEqual(result.catalog.nestedCatalogs,['https://publisher.test/iot/api-catalog']);
  assert.ok(!calls.some(x=>x.url==='https://api.publisher.test/foo'));
  assert.ok(!calls.some(x=>x.url==='https://publisher.test/iot/api-catalog'));
});

test('uses a document-declared api-catalog before the well-known fallback and resolves relative catalog links',async()=>{
  const calls=[],catalog={linkset:[{anchor:'https://app.test/', 'service-desc':[{href:'/openapi.json'}],item:[{href:'/api'}]}]};
  const fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url)==='https://app.test/custom/catalog.json')return response({url:String(url),contentType:'application/linkset+json',body:JSON.stringify(catalog)});
    if(String(url)==='https://app.test/openapi.json')return response({url:String(url),body:JSON.stringify(OPENAPI)});
    throw new Error(`Unexpected catalog fallback or endpoint fetch: ${url}`);
  };
  const result=await discoverBrowserApis({declaredApiDescriptions:[],declaredApiCatalogs:['/custom/catalog.json','https://app.test/custom/catalog.json'],includeWellKnownCatalog:true},{origin:'https://app.test',fetch});
  assert.deepEqual(calls.map(call=>call.url),['https://app.test/custom/catalog.json','https://app.test/openapi.json']);
  assert.equal(result.catalog.discoverySource,'document-link');
  assert.equal(result.catalog.status,'ok');
  assert.deepEqual(result.catalog.apiEndpoints,['https://app.test/api']);
  assert.ok(result.evidence.some(item=>item.code==='API_CATALOG_DISCOVERED'&&item.discoverySource==='document-link'));
  assert.equal(result.descriptions.length,1);
});

test('reports a blocked declared api-catalog without retrying through the well-known fallback',async()=>{
  const calls=[];
  const fetch=async(url,options)=>{calls.push({url:String(url),options});throw new TypeError('CORS blocked');};
  const result=await discoverBrowserApis({declaredApiCatalogs:['https://catalog.vendor.test/api-catalog'],includeWellKnownCatalog:true},{origin:'https://app.test',fetch});
  assert.deepEqual(calls.map(call=>call.url),['https://catalog.vendor.test/api-catalog']);
  assert.equal(calls[0].options.mode,'cors');
  assert.equal(calls[0].options.credentials,'omit');
  assert.equal(result.catalog.status,'fetch_blocked_or_failed');
  assert.equal(result.catalog.discoverySource,'document-link');
  assert.ok(result.evidence.some(item=>item.code==='API_CATALOG_DECLARED_BUT_BLOCKED'&&item.status==='fetch_blocked_or_failed'));
});

test('rejects malformed or non-HTTP declared catalog URLs and bounds catalog traversal',async()=>{
  const calls=[],catalog={linkset:[{anchor:'https://app.test/','item':[{href:'/api'}]}]};
  const fetch=async(url)=>{calls.push(String(url));return response({url:String(url),contentType:'application/linkset+json',body:JSON.stringify(catalog)});};
  const result=await discoverBrowserApis({declaredApiCatalogs:['javascript:alert(1)','data:application/json,{}','https://app.test/catalog-1','/catalog-1','/catalog-2','/catalog-3','/catalog-4'],includeWellKnownCatalog:true},{origin:'https://app.test',fetch});
  assert.deepEqual(calls,['https://app.test/catalog-1','https://app.test/catalog-2','https://app.test/catalog-3']);
  assert.equal(result.catalogs.length,3);
  assert.ok(result.evidence.some(item=>item.code==='API_CATALOG_DECLARATION_INVALID'&&item.count===2));
  assert.ok(result.evidence.some(item=>item.code==='API_CATALOG_DECLARATIONS_TRUNCATED'&&item.selectedCount===3));
  assert.ok(!calls.includes('https://app.test/.well-known/api-catalog'));
});

test('reports truncated document catalog declarations without falling back or fetching arbitrary URLs',async()=>{
  const fetch=async()=>{throw new Error('Truncated declarations must not cause a fallback request');};
  const result=await discoverBrowserApis({declaredApiCatalogs:[],declaredApiCatalogsTruncated:true,includeWellKnownCatalog:true},{origin:'https://app.test',fetch});
  assert.equal(result.catalog.status,'truncated');
  assert.equal(result.catalog.discoverySource,'document-link');
  assert.ok(result.evidence.some(item=>item.code==='API_CATALOG_DECLARATIONS_TRUNCATED'));
  assert.equal(result.catalogs.length,0);
});

test('reports YAML descriptions as unsupported instead of guessing a partial parse',async()=>{
  const fetch=async()=>response({contentType:'application/yaml',body:'openapi: 3.2.0\ninfo:\n  title: Example'});
  const result=await discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.yaml'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch});
  assert.equal(result.descriptions.length,0);
  assert.equal(result.resources[0].status,'unsupported_format');
  assert.equal(result.resources[0].format,'yaml');
});

test('forwards AbortSignal to every fetch and propagates cancellation',async()=>{
  const controller=new AbortController();
  const fetch=async(url,options)=>{assert.equal(options.signal,controller.signal);controller.abort(new Error('cancelled'));throw controller.signal.reason;};
  await assert.rejects(()=>discoverBrowserApis({declaredApiDescriptions:['https://app.test/openapi.json'],includeWellKnownCatalog:false,signal:controller.signal},{origin:'https://app.test',fetch}),/cancelled/);
});

test('does not accept arbitrary discovery URLs outside declared descriptions and current-origin catalog',async()=>{
  const calls=[];
  const fetch=async(url,options)=>{calls.push({url:String(url),options});return response({url:String(url),body:JSON.stringify(OPENAPI)});};
  const result=await discoverBrowserApis({declaredApiDescriptions:['javascript:alert(1)','data:application/json,{}','https://app.test/openapi.json'],includeWellKnownCatalog:false},{origin:'https://app.test',fetch});
  assert.deepEqual(calls.map(x=>x.url),['https://app.test/openapi.json']);
  assert.deepEqual(result.sources,['https://app.test/openapi.json']);
});

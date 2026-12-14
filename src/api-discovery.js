const BASE_HTTP_METHODS=['get','put','post','delete','options','head','patch','trace'];
const STREAMING_MEDIA=new Set(['text/event-stream','application/jsonl','application/json-seq']);
const MAX_DESCRIPTION_BYTES=2*1024*1024;
const MAX_OPERATIONS=250;
const MAX_DECLARED_CATALOGS=3;
const MAX_CATALOG_URL_LENGTH=8192;
const MAX_SCHEMA_REF_DEPTH=8;
const MAX_PATH_ITEM_REF_DEPTH=8;
const MAX_SECURITY_SCHEME_REF_DEPTH=8;
const MAX_RESPONSE_REF_DEPTH=8;
const MAX_RESPONSE_CONTRACTS=32;
const MAX_RESPONSE_MEDIA=16;
const MAX_RESPONSE_SCHEMA_BYTES=32768;
const MAX_TOTAL_RESPONSE_SCHEMA_BYTES=262144;
const MAX_SERVERS=50;
const MAX_SERVER_VARIABLES=50;
const MAX_SERVER_URL_LENGTH=8192;
const MAX_SERVER_VARIABLE_NAME_LENGTH=128;
const MAX_SERVER_VALUE_LENGTH=1024;
const MAX_SERVER_ENUM_VALUES=50;

function safeHttpUrl(raw,base){
  if(raw===undefined||raw===null||raw==='')return null;
  try{const url=new URL(String(raw),base);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;url.hash='';return url;}catch{return null;}
}
function unique(values){return[...new Set(values)];}
function boundedInt(value,fallback,min,max){const n=Number(value);return Number.isInteger(n)?Math.max(min,Math.min(max,n)):fallback;}
function aborted(signal,error){if(signal?.aborted)throw signal.reason??error;}
function formatOf(contentType,url,text){const type=String(contentType??'').split(';')[0].trim().toLowerCase();if(type.includes('yaml')||/\.ya?ml$/i.test(url.pathname))return'yaml';if(type.includes('json')||/^\s*[\[{]/.test(text))return'json';return'unknown';}
function normalizeSecurityRequirements(security){
  if(!Array.isArray(security))return[];
  const out=[];
  for(const item of security){
    if(!item||typeof item!=='object'||Array.isArray(item))continue;
    const requirement=[];
    for(const [name,scopes] of Object.entries(item)){
      if(typeof name!=='string'||!name)continue;
      requirement.push({name,scopes:Array.isArray(scopes)?scopes.filter(scope=>typeof scope==='string').slice(0,128):[]});
    }
    requirement.sort((a,b)=>a.name.localeCompare(b.name));
    out.push(requirement);
  }
  return out;
}
function securityNames(requirements){return unique((requirements??[]).flatMap(requirement=>requirement.map(item=>item.name))).sort();}
function streamingMedia(operation){const media=[];for(const response of Object.values(operation?.responses??{}))for(const type of Object.keys(response?.content??{}))if(STREAMING_MEDIA.has(type))media.push(type);return unique(media).sort();}
function localRef(raw,prefix){if(typeof raw!=='string'||!raw.startsWith(prefix))return null;const key=raw.slice(prefix.length);if(!key||key.includes('/')||key.includes('~'))return null;try{return decodeURIComponent(key);}catch{return null;}}
function resolveSchema(schema,document,depth=0,seen=new Set()){
  if(!schema||typeof schema!=='object'||Array.isArray(schema))return{schema:null,unresolved:true};
  if(depth>MAX_SCHEMA_REF_DEPTH)return{schema:null,unresolved:true};
  if(typeof schema.$ref==='string'){
    const key=localRef(schema.$ref,'#/components/schemas/');if(!key||seen.has(key))return{schema:null,unresolved:true};
    const target=document.components?.schemas?.[key];if(!target||typeof target!=='object')return{schema:null,unresolved:true};
    const next=new Set(seen);next.add(key);const resolvedTarget=resolveSchema(target,document,depth+1,next);
    const supportsRefSiblings=/^3\.(?:1|2)(?:\.|$)/.test(String(document.openapi??'')),hasSiblings=Object.keys(schema).some(name=>name!=='$ref');
    if(!supportsRefSiblings||!hasSiblings||resolvedTarget.unresolved)return resolvedTarget;
    const siblingSchema=structuredClone(schema);delete siblingSchema.$ref;const resolvedSiblings=resolveSchema(siblingSchema,document,depth+1,next);
    if(resolvedSiblings.unresolved)return{schema:null,unresolved:true};
    return{schema:{allOf:[resolvedTarget.schema,resolvedSiblings.schema]},unresolved:false};
  }
  const out={};let unresolved=false;
  for(const [key,value] of Object.entries(schema)){
    if(key==='$ref')continue;
    if(key==='properties'&&value&&typeof value==='object'&&!Array.isArray(value)){
      const properties={};for(const [name,property] of Object.entries(value)){const resolved=resolveSchema(property,document,depth+1,new Set(seen));if(resolved.unresolved){unresolved=true;continue;}properties[name]=resolved.schema;}out.properties=properties;continue;
    }
    if(key==='items'&&value&&typeof value==='object'){const resolved=resolveSchema(value,document,depth+1,new Set(seen));if(resolved.unresolved)unresolved=true;else out.items=resolved.schema;continue;}
    if(['allOf','anyOf','oneOf','prefixItems'].includes(key)&&Array.isArray(value)){const resolvedItems=[];for(const item of value){const resolved=resolveSchema(item,document,depth+1,new Set(seen));if(resolved.unresolved)unresolved=true;else resolvedItems.push(resolved.schema);}out[key]=resolvedItems;continue;}
    if(key==='additionalProperties'&&value&&typeof value==='object'){const resolved=resolveSchema(value,document,depth+1,new Set(seen));if(resolved.unresolved)unresolved=true;else out.additionalProperties=resolved.schema;continue;}
    out[key]=structuredClone(value);
  }
  if(/^3\.0(?:\.|$)/.test(String(document.openapi??''))&&Object.hasOwn(out,'nullable')){
    const nullable=out.nullable;delete out.nullable;
    if(typeof nullable!=='boolean')unresolved=true;
    else if(nullable===true&&typeof out.type==='string')out.type=[out.type,'null'];
  }
  const required=Array.isArray(out.required)?out.required.filter(x=>typeof x==='string'):[];if(required.length&&out.properties)for(const name of required)if(!Object.hasOwn(out.properties,name))unresolved=true;
  return{schema:out,unresolved};
}
function resolvePathItem(pathItem,document,depth=0,seen=new Set()){
  if(!pathItem||typeof pathItem!=='object'||Array.isArray(pathItem))return null;
  if(typeof pathItem.$ref!=='string')return pathItem;
  if(depth>MAX_PATH_ITEM_REF_DEPTH)return null;
  if(Object.keys(pathItem).some(key=>key!=='$ref'&&!key.startsWith('x-')))return null;
  const key=localRef(pathItem.$ref,'#/components/pathItems/');if(!key||seen.has(key))return null;
  const target=document.components?.pathItems?.[key];if(!target||typeof target!=='object'||Array.isArray(target))return null;
  const next=new Set(seen);next.add(key);return resolvePathItem(target,document,depth+1,next);
}
function resolveParameter(parameter,document){
  let source=parameter;
  if(parameter&&typeof parameter==='object'&&typeof parameter.$ref==='string'){const key=localRef(parameter.$ref,'#/components/parameters/');if(!key)return{parameter:null,unresolved:true};source=document.components?.parameters?.[key];}
  if(!source||typeof source!=='object'||Array.isArray(source)||typeof source.name!=='string'||typeof source.in!=='string')return{parameter:null,unresolved:true};
  if(source.schema){const resolved=resolveSchema(source.schema,document);return{parameter:{name:source.name,in:source.in,required:Boolean(source.required),style:typeof source.style==='string'?source.style:null,explode:typeof source.explode==='boolean'?source.explode:null,schema:resolved.schema},unresolved:resolved.unresolved||!resolved.schema};}
  return{parameter:{name:source.name,in:source.in,required:Boolean(source.required),style:typeof source.style==='string'?source.style:null,explode:typeof source.explode==='boolean'?source.explode:null,schema:null},unresolved:true};
}
function mergedParameters(pathItem,operation,document){const map=new Map();let unresolvedRequired=false;const consume=list=>{for(const raw of Array.isArray(list)?list:[]){const resolved=resolveParameter(raw,document);if(resolved.parameter){map.set(`${resolved.parameter.in}:${resolved.parameter.name}`,resolved.parameter);if(resolved.unresolved&&resolved.parameter.required)unresolvedRequired=true;}else unresolvedRequired=true;}};consume(pathItem?.parameters);consume(operation?.parameters);return{parameters:[...map.values()],unresolvedRequired};}
function resolveRequestBody(requestBody,document){
  if(requestBody===undefined)return{requestBody:null,unresolvedRequired:false};
  let source=requestBody;if(requestBody&&typeof requestBody==='object'&&typeof requestBody.$ref==='string'){const key=localRef(requestBody.$ref,'#/components/requestBodies/');if(!key)return{requestBody:null,unresolvedRequired:true};source=document.components?.requestBodies?.[key];}
  if(!source||typeof source!=='object'||Array.isArray(source))return{requestBody:null,unresolvedRequired:true};
  const required=Boolean(source.required),media=source.content?.['application/json'];if(!media?.schema)return{requestBody:{required,contentType:null,schema:null},unresolvedRequired:required};
  const resolved=resolveSchema(media.schema,document);return{requestBody:{required,contentType:'application/json',schema:resolved.unresolved?null:resolved.schema},unresolvedRequired:required&&resolved.unresolved};
}
function resolveSecurityScheme(scheme,document,depth=0,seen=new Set()){
  if(!scheme||typeof scheme!=='object'||Array.isArray(scheme)||depth>MAX_SECURITY_SCHEME_REF_DEPTH)return null;
  if(typeof scheme.$ref!=='string')return scheme;
  const name=localRef(scheme.$ref,'#/components/securitySchemes/');
  if(!name||seen.has(name))return null;
  const siblings=Object.keys(scheme).filter(key=>key!=='$ref');
  if(!/^3\.0(?:\.|$)/.test(String(document.openapi??''))&&siblings.some(key=>!['summary','description'].includes(key)))return null;
  const target=document.components?.securitySchemes?.[name];
  if(!target)return null;
  const next=new Set(seen);next.add(name);
  return resolveSecurityScheme(target,document,depth+1,next);
}
function resolveResponse(response,document,depth=0,seen=new Set()){
  if(!response||typeof response!=='object'||Array.isArray(response)||depth>MAX_RESPONSE_REF_DEPTH)return null;
  if(typeof response.$ref!=='string')return response;
  const name=localRef(response.$ref,'#/components/responses/');
  if(!name||seen.has(name))return null;
  const siblings=Object.keys(response).filter(key=>key!=='$ref');
  if(!/^3\.0(?:\.|$)/.test(String(document.openapi??''))&&siblings.some(key=>!['summary','description'].includes(key)))return null;
  const responses=document.components?.responses;if(!responses||typeof responses!=='object'||Array.isArray(responses)||!Object.hasOwn(responses,name))return null;
  const target=responses[name];if(!target)return null;
  const next=new Set(seen);next.add(name);return resolveResponse(target,document,depth+1,next);
}
function responseContracts(operation,document,budget){
  const source=operation?.responses;
  if(!source||typeof source!=='object'||Array.isArray(source))return{contracts:[],truncated:false,unresolved:true};
  const entries=Object.entries(source),truncated=entries.length>MAX_RESPONSE_CONTRACTS,contracts=[];
  for(const [status,raw] of entries.slice(0,MAX_RESPONSE_CONTRACTS)){
    const response=resolveResponse(raw,document);
    if(!/^(?:[1-5][0-9]{2}|[1-5][xX]{2}|default)$/.test(status)||!response){contracts.push({status,unresolved:true,mediaTruncated:false,media:[]});continue;}
    const content=response.content;
    if(content!==undefined&&(!content||typeof content!=='object'||Array.isArray(content))){contracts.push({status,unresolved:true,mediaTruncated:false,media:[]});continue;}
    const mediaEntries=Object.entries(content??{}),mediaTruncated=mediaEntries.length>MAX_RESPONSE_MEDIA,media=[];
    for(const [type,record] of mediaEntries.slice(0,MAX_RESPONSE_MEDIA)){
      if(!type||!record||typeof record!=='object'||Array.isArray(record)){media.push({type:type.toLowerCase(),schema:null,unresolved:true});continue;}
      if(record.schema===undefined){media.push({type:type.toLowerCase(),schema:null,unresolved:false});continue;}
      let size;
      try{size=new TextEncoder().encode(JSON.stringify(record.schema)).byteLength;}catch{size=Infinity;}
      if(size>MAX_RESPONSE_SCHEMA_BYTES||budget.used+size>MAX_TOTAL_RESPONSE_SCHEMA_BYTES){media.push({type:type.toLowerCase(),schema:null,unresolved:true});continue;}
      budget.used+=size;
      const schema=resolveSchema(record.schema,document);
      media.push({type:type.toLowerCase(),schema:schema?.schema??null,unresolved:Boolean(schema?.unresolved)});
    }
    contracts.push({status,unresolved:false,mediaTruncated,media});
  }
  return{contracts,truncated,unresolved:false};
}
function securitySchemeRecords(document){
  return Object.entries(document.components?.securitySchemes??{}).map(([name,rawScheme])=>{
    const scheme=resolveSecurityScheme(rawScheme,document);
    return{
    name,type:typeof scheme?.type==='string'?scheme.type:'unresolved',
    in:typeof scheme?.in==='string'?scheme.in:null,
    parameterName:typeof scheme?.name==='string'?scheme.name:null,
    scheme:typeof scheme?.scheme==='string'?scheme.scheme:null,
    bearerFormat:typeof scheme?.bearerFormat==='string'?scheme.bearerFormat:null,
    openIdConnectUrl:typeof scheme?.openIdConnectUrl==='string'?scheme.openIdConnectUrl:null,
    oauthFlows:scheme?.flows&&typeof scheme.flows==='object'?Object.keys(scheme.flows).sort():[]
  }}).sort((a,b)=>a.name.localeCompare(b.name));
}
function serverRecords(servers){
  const out=[];
  for(const item of Array.isArray(servers)?servers:[]){
    if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.url!=='string'||item.url.length>MAX_SERVER_URL_LENGTH)continue;
    const variables={};
    for(const [name,variable] of Object.entries(item.variables??{}).slice(0,MAX_SERVER_VARIABLES)){
      if(!name||name.length>MAX_SERVER_VARIABLE_NAME_LENGTH||!variable||typeof variable!=='object'||Array.isArray(variable))continue;
      const record={};
      if(typeof variable.default==='string'&&variable.default.length<=MAX_SERVER_VALUE_LENGTH)record.default=variable.default;
      if(Array.isArray(variable.enum)){
        if(variable.enum.length>MAX_SERVER_ENUM_VALUES||variable.enum.some(value=>typeof value!=='string'||value.length>MAX_SERVER_VALUE_LENGTH))continue;
        record.enum=[...variable.enum];
      }
      Object.defineProperty(variables,name,{value:record,enumerable:true,writable:true,configurable:true});
    }
    out.push({url:item.url,variables});
    if(out.length>=MAX_SERVERS)break;
  }
  return out;
}
function operationRecord(method,path,pathItem,operation,topSecurityRequirements,securitySchemeMap,document,responseBudget){
  const parameters=mergedParameters(pathItem,operation,document),body=resolveRequestBody(operation.requestBody,document),responses=responseContracts(operation,document,responseBudget);
  const securityRequirements=Object.hasOwn(operation,'security')?normalizeSecurityRequirements(operation.security):topSecurityRequirements;
  const security=securityNames(securityRequirements);
  const operationSecuritySchemes=security.map(name=>securitySchemeMap.get(name)??{name,type:'unresolved',in:null,parameterName:null,scheme:null,bearerFormat:null,openIdConnectUrl:null,oauthFlows:[]});
  const selectedServers=Object.hasOwn(operation,'servers')?operation.servers:Object.hasOwn(pathItem,'servers')?pathItem.servers:document.servers;
  const serverDefinitions=serverRecords(selectedServers),servers=serverDefinitions.map(item=>item.url);
  return{method,path,operationId:typeof operation.operationId==='string'?operation.operationId:null,summary:typeof operation.summary==='string'?operation.summary:null,tags:Array.isArray(operation.tags)?operation.tags.filter(x=>typeof x==='string').slice(0,20):[],servers,serverDefinitions,security,securityRequirements,securitySchemes:operationSecuritySchemes,streamingMedia:streamingMedia(operation),responseContracts:responses.contracts,responseContractsTruncated:responses.truncated,responseContractsUnresolved:responses.unresolved,parameters:parameters.parameters,requestBody:body.requestBody,hasUnresolvedRequiredInputs:Boolean(parameters.unresolvedRequired||body.unresolvedRequired)};
}
function parseOpenApiDocument(document,url){
  if(!document||typeof document!=='object'||Array.isArray(document))return{ok:false,reason:'invalid_document'};
  const version=typeof document.openapi==='string'?document.openapi:'';if(!/^3\.(?:0|1|2)(?:\.|$)/.test(version))return{ok:false,reason:'unsupported_openapi_version',version:version||null};
  const securitySchemes=securitySchemeRecords(document),securitySchemeMap=new Map(securitySchemes.map(scheme=>[scheme.name,scheme]));
  const topSecurityRequirements=normalizeSecurityRequirements(document.security),topSecurity=securityNames(topSecurityRequirements),operations=[],responseBudget={used:0},oas32=/^3\.2(?:\.|$)/.test(version),supportsComponentPathItems=!/^3\.0(?:\.|$)/.test(version),standardMethods=oas32?[...BASE_HTTP_METHODS,'query']:BASE_HTTP_METHODS;let unresolvedPathItemCount=0;
  outer:for(const [path,rawPathItem] of Object.entries(document.paths??{})){
    const pathItem=typeof rawPathItem?.$ref==='string'&&!supportsComponentPathItems?null:resolvePathItem(rawPathItem,document);if(!pathItem){unresolvedPathItemCount+=1;continue;}
    for(const method of standardMethods){const operation=pathItem[method];if(!operation||typeof operation!=='object'||Array.isArray(operation))continue;operations.push(operationRecord(method.toUpperCase(),path,pathItem,operation,topSecurityRequirements,securitySchemeMap,document,responseBudget));if(operations.length>=MAX_OPERATIONS)break outer;}
    const additional=oas32?pathItem.additionalOperations:pathItem['x-oai-additionalOperations'];
    if(additional&&typeof additional==='object'&&!Array.isArray(additional))for(const [method,operation] of Object.entries(additional)){if(!method||!operation||typeof operation!=='object'||Array.isArray(operation)||standardMethods.includes(method.toLowerCase()))continue;operations.push(operationRecord(method,path,pathItem,operation,topSecurityRequirements,securitySchemeMap,document,responseBudget));if(operations.length>=MAX_OPERATIONS)break outer;}
  }
  const serverDefinitions=serverRecords(document.servers),servers=serverDefinitions.map(item=>item.url);
  return{ok:true,description:{url,openapi:version,title:typeof document.info?.title==='string'?document.info.title:null,version:typeof document.info?.version==='string'?document.info.version:null,servers,serverDefinitions,security:topSecurity,securityRequirements:topSecurityRequirements,operationCount:operations.length,operationInventoryTruncated:operations.length>=MAX_OPERATIONS,unresolvedPathItemCount},operations,securitySchemes};
}
function linkTargets(value,base){if(value===undefined||value===null)return[];const items=Array.isArray(value)?value:[value],out=[];for(const item of items){if(item===undefined||item===null)continue;const raw=typeof item==='string'?item:item?.href;const url=safeHttpUrl(raw,base);if(url)out.push(url.href);}return out;}
function parseCatalog(document,catalogUrl){const descriptionUrls=[],apiEndpoints=[],nestedCatalogs=[];for(const entry of Array.isArray(document?.linkset)?document.linkset:[]){const anchor=safeHttpUrl(entry?.anchor,catalogUrl)?.href??catalogUrl;descriptionUrls.push(...linkTargets(entry?.['service-desc'],anchor));apiEndpoints.push(...linkTargets(entry?.item,anchor));nestedCatalogs.push(...linkTargets(entry?.['api-catalog'],anchor));}return{descriptionUrls:unique(descriptionUrls),apiEndpoints:unique(apiEndpoints),nestedCatalogs:unique(nestedCatalogs)};}
async function readBoundedText(response,signal){
  const reader=response?.body?.getReader?.();
  if(!reader){const text=await response.text(),bytes=new TextEncoder().encode(text).byteLength;return bytes>MAX_DESCRIPTION_BYTES?{ok:false,status:'too_large',bytes}:{ok:true,text,bytes};}
  const decoder=new TextDecoder();let bytes=0,text='';
  try{
    while(true){
      aborted(signal);
      const {value,done}=await reader.read();
      aborted(signal);
      if(done)break;
      const chunk=value instanceof Uint8Array?value:new Uint8Array(value);
      bytes+=chunk.byteLength;
      if(bytes>MAX_DESCRIPTION_BYTES){try{await reader.cancel('response too large');}catch{}return{ok:false,status:'too_large',bytes};}
      text+=decoder.decode(chunk,{stream:true});
    }
    text+=decoder.decode();
    return{ok:true,text,bytes};
  }finally{try{reader.releaseLock();}catch{}}
}
async function fetchText(url,origin,fetchFn,signal,accept){
  const sameOrigin=url.origin===origin;let response;try{response=await fetchFn(url.href,{method:'GET',mode:'cors',credentials:sameOrigin?'same-origin':'omit',redirect:'follow',headers:{Accept:accept},signal});}catch(error){aborted(signal,error);return{ok:false,status:'fetch_blocked_or_failed',error:error instanceof Error?error.message:String(error)};}
  const finalUrl=safeHttpUrl(response?.url||url.href,url.href)?.href??url.href;if(!response?.ok)return{ok:false,status:'http_error',httpStatus:response?.status??0,finalUrl};
  const declaredLength=Number(response.headers?.get?.('content-length'));if(Number.isFinite(declaredLength)&&declaredLength>MAX_DESCRIPTION_BYTES)return{ok:false,status:'too_large',bytes:declaredLength,finalUrl};
  let read;try{read=await readBoundedText(response,signal);}catch(error){aborted(signal,error);return{ok:false,status:'read_failed',error:error instanceof Error?error.message:String(error),finalUrl};}aborted(signal);if(!read.ok)return{...read,finalUrl};return{ok:true,text:read.text,contentType:response.headers?.get?.('content-type')??'',finalUrl,httpStatus:response.status};
}

export async function discoverBrowserApis(options={},runtime={}){
  const originUrl=safeHttpUrl(runtime.origin??globalThis.location?.origin);if(!originUrl)throw new TypeError('A valid http(s) browser origin is required');
  const origin=originUrl.origin,fetchFn=runtime.fetch??globalThis.fetch;if(typeof fetchFn!=='function')throw new TypeError('Browser fetch is unavailable');
  const signal=options.signal,maxDescriptions=boundedInt(options.maxDescriptions,3,1,5),includeCatalog=options.includeWellKnownCatalog!==false,sources=[];
  for(const raw of Array.isArray(options.declaredApiDescriptions)?options.declaredApiDescriptions:[]){const url=safeHttpUrl(raw,origin);if(url&&!sources.includes(url.href))sources.push(url.href);}
  const rawCatalogs=Array.isArray(options.declaredApiCatalogs)?options.declaredApiCatalogs:[],declaredCatalogs=[],catalogDeclarationsTruncated=options.declaredApiCatalogsTruncated===true||rawCatalogs.length>MAX_DECLARED_CATALOGS*4;let invalidCatalogCount=0;
  for(const raw of rawCatalogs.slice(0,MAX_DECLARED_CATALOGS*4)){
    const url=typeof raw==='string'&&raw.length<=MAX_CATALOG_URL_LENGTH?safeHttpUrl(raw,origin):null;
    if(!url){invalidCatalogCount++;continue;}
    if(!declaredCatalogs.some(item=>item.href===url.href))declaredCatalogs.push(url);
  }
  const catalogUrls=declaredCatalogs.length?declaredCatalogs.slice(0,MAX_DECLARED_CATALOGS):rawCatalogs.length||catalogDeclarationsTruncated?[]:includeCatalog?[new URL('/.well-known/api-catalog',origin)]:[];
  const catalogSource=declaredCatalogs.length||catalogDeclarationsTruncated||rawCatalogs.length?'document-link':'well-known',catalogs=[],evidence=[];
  if(rawCatalogs.length&&invalidCatalogCount)evidence.push({code:'API_CATALOG_DECLARATION_INVALID',count:invalidCatalogCount});
  if(declaredCatalogs.length>MAX_DECLARED_CATALOGS||catalogDeclarationsTruncated)evidence.push({code:'API_CATALOG_DECLARATIONS_TRUNCATED',declaredCount:rawCatalogs.length,selectedCount:Math.min(declaredCatalogs.length,MAX_DECLARED_CATALOGS)});
  for(const catalogUrl of catalogUrls){
    const fetched=await fetchText(catalogUrl,origin,fetchFn,signal,'application/linkset+json, application/json;q=0.9');
    const record={status:fetched.ok?'ok':fetched.status,url:catalogUrl.href,finalUrl:fetched.finalUrl??null,discoverySource:catalogSource,descriptionCount:0,apiEndpoints:[],nestedCatalogs:[],...(!fetched.ok&&fetched.httpStatus?{httpStatus:fetched.httpStatus}:{})};
    if(fetched.ok){
      const format=formatOf(fetched.contentType,safeHttpUrl(fetched.finalUrl,catalogUrl.href)??catalogUrl,fetched.text);
      if(format==='json'){
        try{const parsedCatalog=parseCatalog(JSON.parse(fetched.text),fetched.finalUrl??catalogUrl.href);record.descriptionCount=parsedCatalog.descriptionUrls.length;record.apiEndpoints=parsedCatalog.apiEndpoints;record.nestedCatalogs=parsedCatalog.nestedCatalogs;for(const discovered of parsedCatalog.descriptionUrls)if(!sources.includes(discovered))sources.push(discovered);}
        catch{record.status='invalid_json';}
      }else record.status='unsupported_format';
    }
    catalogs.push(record);
    if(record.status==='ok')evidence.push({code:'API_CATALOG_DISCOVERED',url:record.url,discoverySource:record.discoverySource,descriptionCount:record.descriptionCount,apiEndpointCount:record.apiEndpoints.length,nestedCatalogCount:record.nestedCatalogs.length});
    else if(record.discoverySource==='document-link'&&record.status!=='ok')evidence.push({code:'API_CATALOG_DECLARED_BUT_BLOCKED',url:record.url,status:record.status,...(record.httpStatus?{httpStatus:record.httpStatus}:{})});
  }
  const catalog=catalogs[0]??{status:catalogDeclarationsTruncated?'truncated':rawCatalogs.length?'invalid_url':includeCatalog?'not_checked':'disabled',url:null,finalUrl:null,apiEndpoints:[],nestedCatalogs:[],...(catalogSource==='document-link'?{discoverySource:'document-link'}:{})};
  const selected=sources.slice(0,maxDescriptions),resources=[],descriptions=[],operations=[],securityMap=new Map();
  for(const source of selected){
    const url=safeHttpUrl(source,origin);if(!url)continue;
    const fetched=await fetchText(url,origin,fetchFn,signal,'application/openapi+json, application/vnd.oai.openapi+json, application/json');
    if(!fetched.ok){resources.push({url:url.href,status:fetched.status,...(fetched.httpStatus?{httpStatus:fetched.httpStatus}:{})});evidence.push({code:'API_DESCRIPTION_FETCH_FAILED',url:url.href,status:fetched.status});continue;}
    const finalUrl=safeHttpUrl(fetched.finalUrl,url.href)??url,format=formatOf(fetched.contentType,finalUrl,fetched.text);if(format!=='json'){resources.push({url:url.href,finalUrl:finalUrl.href,status:'unsupported_format',format});evidence.push({code:'API_DESCRIPTION_UNSUPPORTED_FORMAT',url:finalUrl.href,format});continue;}
    let document;try{document=JSON.parse(fetched.text);}catch{resources.push({url:url.href,finalUrl:finalUrl.href,status:'invalid_json',format});evidence.push({code:'API_DESCRIPTION_INVALID_JSON',url:finalUrl.href});continue;}
    const parsed=parseOpenApiDocument(document,finalUrl.href);if(!parsed.ok){resources.push({url:url.href,finalUrl:finalUrl.href,status:parsed.reason,format,openapi:parsed.version??null});evidence.push({code:'API_DESCRIPTION_NOT_SUPPORTED',url:finalUrl.href,reason:parsed.reason});continue;}
    resources.push({url:url.href,finalUrl:finalUrl.href,status:'parsed',format:'json',openapi:parsed.description.openapi});descriptions.push(parsed.description);for(const op of parsed.operations)operations.push({...op,descriptionUrl:finalUrl.href});for(const scheme of parsed.securitySchemes)if(!securityMap.has(scheme.name))securityMap.set(scheme.name,scheme);evidence.push({code:'OPENAPI_DESCRIPTION_PARSED',url:finalUrl.href,openapi:parsed.description.openapi,operationCount:parsed.description.operationCount});if(parsed.description.unresolvedPathItemCount)evidence.push({code:'OPENAPI_PATH_ITEM_REFS_UNRESOLVED',url:finalUrl.href,count:parsed.description.unresolvedPathItemCount});
  }
  const securitySchemes=[...securityMap.values()].sort((a,b)=>a.name.localeCompare(b.name)),environmentPatch=descriptions.length?{api:'documented'}:{};
  return{sources:selected,catalog,catalogs,resources,descriptions,operations,securitySchemes,evidence,environmentPatch,limits:{maxDescriptions,maxDeclaredCatalogs:MAX_DECLARED_CATALOGS,maxDeclaredCatalogLinks:MAX_DECLARED_CATALOGS*4,maxCatalogUrlLength:MAX_CATALOG_URL_LENGTH,maxOperationsPerDescription:MAX_OPERATIONS,maxDescriptionBytes:MAX_DESCRIPTION_BYTES,maxSchemaRefDepth:MAX_SCHEMA_REF_DEPTH,maxPathItemRefDepth:MAX_PATH_ITEM_REF_DEPTH,maxSecuritySchemeRefDepth:MAX_SECURITY_SCHEME_REF_DEPTH}};
}

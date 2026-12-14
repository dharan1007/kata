import test from 'node:test';
import assert from 'node:assert/strict';
import {compileOpenApiCandidates,previewOpenApiRequest} from '../src/api-adapter.js';

const colors={type:'object',properties:{R:{type:'integer'},G:{type:'integer'},B:{type:'integer'}}};
const discoveryFor=(parameters)=>({descriptions:[{url:'https://app.test/openapi.json',servers:['https://app.test/api'],openapi:'3.2.1'}],operations:[{method:'GET',path:'/colors',operationId:'getColors',summary:'Get colors',security:[],securityRequirements:[],securitySchemes:[],streamingMedia:[],descriptionUrl:'https://app.test/openapi.json',parameters}],securitySchemes:[]});
const compile=(parameters)=>compileOpenApiCandidates(discoveryFor(parameters));
const colorParameter=(style,explode)=>({name:'color',in:'query',required:true,schema:colors,...(style?{style}:{}),...(explode===undefined?{}:{explode})});
const input={query:{color:{R:100,G:200,B:150}}};

test('compiles bounded scalar object query parameters and serializes deepObject per OAS 3.2.1',()=>{
  const result=compile([colorParameter('deepObject')]);
  assert.equal(result.tools.length,1);
  const candidate=result.tools[0];
  assert.deepEqual(candidate.inputSchema.properties.query.properties.color.properties,colors.properties);
  assert.equal(candidate.inputSchema.properties.query.properties.color.additionalProperties,false);
  assert.equal(previewOpenApiRequest(candidate,input).url,'https://app.test/api/colors?color%5BR%5D=100&color%5BG%5D=200&color%5BB%5D=150');
});

test('serializes object parameters for form and bounded delimited query styles',()=>{
  const expected=new Map([
    ['form-true','https://app.test/api/colors?R=100&G=200&B=150'],
    ['form-false','https://app.test/api/colors?color=R,100,G,200,B,150'],
    ['spaceDelimited-false','https://app.test/api/colors?color=R%20100%20G%20200%20B%20150'],
    ['pipeDelimited-false','https://app.test/api/colors?color=R%7C100%7CG%7C200%7CB%7C150']
  ]);
  for(const [caseName,url] of expected){const [style,explodeText]=caseName.split('-');const candidate=compile([colorParameter(style,explodeText==='true')]).tools[0];assert.equal(previewOpenApiRequest(candidate,input).url,url,caseName);}
  const defaultForm=compile([{name:'color',in:'query',required:true,schema:colors}]).tools[0];
  assert.equal(previewOpenApiRequest(defaultForm,input).url,'https://app.test/api/colors?R=100&G=200&B=150');
});

test('percent-encodes object keys, delimiters and values and rejects unknown properties',()=>{
  const parameter={name:'filter',in:'query',required:true,style:'deepObject',schema:{type:'object',properties:{'tag name':{type:'string'}}}};
  const candidate=compile([parameter]).tools[0];
  assert.equal(previewOpenApiRequest(candidate,{query:{filter:{'tag name':'blue/red + green'}}}).url,'https://app.test/api/colors?filter%5Btag%20name%5D=blue%2Fred%20%2B%20green');
  assert.equal(previewOpenApiRequest(candidate,{query:{filter:{'tag name':"! '()*"}}}).url,'https://app.test/api/colors?filter%5Btag%20name%5D=%21%20%27%28%29%2A');
  assert.throws(()=>previewOpenApiRequest(candidate,{query:{filter:{'tag name':'blue',other:'extra'}}}),/Unsupported query object property/);
});

test('rejects nested deepObject shapes and exposes optional unsupported-object evidence',()=>{
  const nested={name:'filter',in:'query',required:true,style:'deepObject',schema:{type:'object',properties:{color:{type:'object',properties:{R:{type:'integer'}}}}}};
  assert.equal(compile([nested]).tools.length,0);
  assert.equal(compile([nested]).rejected[0].reason,'unsupported_required_input');
  const optional={...nested,required:false};
  const candidate=compile([optional]).tools[0];
  assert.deepEqual(candidate.execution.unsupportedParameters,[{name:'filter',in:'query',reason:'unsupported_object_parameter_contract'}]);
  assert.equal(candidate.inputSchema.properties.query,undefined);
});

test('rejects object-property collisions with other query parameters before preview',()=>{
  const result=compile([colorParameter('form',true),{name:'R',in:'query',schema:{type:'string'}}]);
  assert.equal(result.tools.length,0);
  assert.equal(result.rejected[0].reason,'query_parameter_name_collision');
});

test('rejects undefined object serialization combinations and unbounded properties',()=>{
  assert.equal(compile([colorParameter('spaceDelimited',true)]).rejected[0].reason,'unsupported_required_input');
  assert.equal(compile([{...colorParameter('deepObject'),allowReserved:true}]).rejected[0].reason,'unsupported_required_input');
  const tooMany=Object.fromEntries(Array.from({length:33},(_,i)=>[`p${i}`,{type:'string'}]));
  assert.equal(compile([{name:'filter',in:'query',required:true,style:'deepObject',schema:{type:'object',properties:tooMany}}]).rejected[0].reason,'unsupported_required_input');
});

test('keeps prototype-named properties as bounded data keys',()=>{
  const properties=JSON.parse('{"__proto__":{"type":"string"}}');
  const candidate=compile([{name:'filter',in:'query',required:true,style:'deepObject',schema:{type:'object',properties}}]).tools[0];
  const filter=Object.fromEntries([['__proto__','safe']]);
  assert.equal(previewOpenApiRequest(candidate,{query:{filter}}).url,'https://app.test/api/colors?filter%5B__proto__%5D=safe');
});

test('keeps a prototype-named query parameter within the compiled schema',()=>{
  const candidate=compile([{name:'__proto__',in:'query',required:true,style:'deepObject',schema:{type:'object',properties:{R:{type:'integer'}}}}]).tools[0];
  const query=Object.fromEntries([['__proto__',{R:100}]]);
  assert.equal(previewOpenApiRequest(candidate,{query}).url,'https://app.test/api/colors?__proto__%5BR%5D=100');
});

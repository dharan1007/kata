import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAuthorizedExecutionPreview,executePageApiRequest} from '../src/api-execution.js';

const ORIGIN='https://app.test';
function candidate(method){
  return{
    kind:'openapi-candidate',name:'bodyOperation',inputSchema:{type:'object',properties:{body:{type:'object',additionalProperties:true}},additionalProperties:false},
    execution:{mode:'preview-only',method,urlTemplate:`${ORIGIN}/api/items`,security:[],securityRequirements:[],securitySchemes:[],streamingMedia:[]}
  };
}

test('bodyless GET and HEAD remain executable, while supplied bodies are blocked in preview',()=>{
  for(const method of ['GET','HEAD']){
    const operation=candidate(method);
    assert.equal(buildAuthorizedExecutionPreview(operation,{},ORIGIN).readyToExecute,true);
    const preview=buildAuthorizedExecutionPreview(operation,{body:{query:'items'}},ORIGIN);
    assert.equal(preview.readyToExecute,false);
    assert.equal(preview.blockedReason,'browser_method_body_unsupported');
    assert.equal(preview.body,'{"query":"items"}');
  }
});

test('QUERY with a JSON body remains executable',()=>{
  const preview=buildAuthorizedExecutionPreview(candidate('QUERY'),{body:{query:'items'}},ORIGIN);
  assert.equal(preview.readyToExecute,true);
  assert.equal(preview.body,'{"query":"items"}');
});

test('direct GET or HEAD execution rejects bodies before credential resolution or fetch',async()=>{
  for(const method of ['GET','HEAD']){
    let fetched=false,resolved=false;
    await assert.rejects(()=>executePageApiRequest({method,url:`${ORIGIN}/api/items`,body:'{}',credentials:'omit',redirect:'error',credentialBindings:[{}]}, {
      location:{origin:ORIGIN},
      async resolveCredential(){resolved=true;throw new Error('must not resolve');},
      async fetch(){fetched=true;throw new Error('must not fetch');}
    }),new RegExp(`Browser ${method} requests cannot include a body`));
    assert.equal(resolved,false);
    assert.equal(fetched,false);
  }
});

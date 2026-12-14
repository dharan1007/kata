import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyApiResponseContract} from '../src/api-execution.js';

test('response media selection prefers the matching type wildcard over */* regardless of declaration order',()=>{
  const response={status:200,contentType:'application/json',bodyText:'{"specific":true}'};
  const specific={type:'application/*',schema:{type:'object',required:['specific']}};
  const generic={type:'*/*',schema:{type:'object',required:['generic']}};
  for(const media of [[generic,specific],[specific,generic]]){
    const result=classifyApiResponseContract(response,[{status:'200',media}]);
    assert.equal(result.status,'valid');
    assert.equal(result.mediaType,'application/json');
  }
});

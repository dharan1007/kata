import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {assertSchema,validateSchema} from '../lib/shared/schema.js';

test('rejects malformed regex patterns as INVALID_SCHEMA instead of throwing a raw RegExp exception',()=>{
  assert.throws(
    ()=>assertSchema({type:'string',pattern:'['},'value'),
    error=>error instanceof Error&&error.message==='INVALID_SCHEMA'&&Array.isArray(error.details)&&error.details.some(detail=>detail.includes('Invalid pattern schema'))
  );
});

test('rejects oversized regex patterns at the shared executable schema boundary',()=>{
  const oversized=`^${'a'.repeat(1025)}$`;
  assert.throws(
    ()=>assertSchema({type:'string',pattern:oversized},'aaa'),
    error=>error instanceof Error&&error.message==='INVALID_SCHEMA'&&Array.isArray(error.details)&&error.details.some(detail=>detail.includes('Invalid pattern schema'))
  );
});

test('rejects ambiguous regex syntax before evaluating a ReDoS payload',()=>{
  for(const pattern of ['(a+)+$','(a|aa)+$','a*a*a*a*b','^a{4097}$']){
    assert.throws(()=>assertSchema({type:'string',pattern},'safe'),error=>error?.message==='INVALID_SCHEMA');
  }
  const moduleUrl=new URL('../lib/shared/schema.js',import.meta.url).href;
  const source=`import {assertSchema} from ${JSON.stringify(moduleUrl)}; try { assertSchema({type:'string',pattern:'(a+)+$'},'a'.repeat(32)+'!'); console.log('accepted'); } catch (error) { console.log(error.message); }`;
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',timeout:1000,windowsHide:true});
  assert.equal(result.error,undefined,`validator exceeded its 1-second hard timeout: ${result.error?.code}`);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),'INVALID_SCHEMA');
});

test('direct schema validation fails closed for unsupported regex syntax',()=>{
  assert.match(validateSchema({type:'string',pattern:'(a+)+$'},'safe').join(' '),/unsupported by the bounded validator/);
});

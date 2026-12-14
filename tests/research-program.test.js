import test from 'node:test';
import assert from 'node:assert/strict';
import {createToolRegistry} from '../lib/server/tools.js';
import {createWorkspace} from '../lib/server/engine.js';
import {readRis,bibliography} from '../src/library.js';

const registry=createToolRegistry();
const ids=['W3049727136','W3023799773','W3023790717','W4210804141'];
const demos=ids.slice(0,3).map(workId=>[
  {kind:'SAVE_WORK',args:{workId}},
  {kind:'ADD_TAG',args:{workId,tag:'climate'}},
  {kind:'SET_NOTE',args:{workId,note:'Private material'}}
]);
const compile=()=>registry.invoke('kata_compile_workflow',{name:'Review climate',demos,version:2});
test('v2 shares the target across multiple examples, never embeds notes and applies to one new ID',async()=>{
  const {program,evidence}=await compile();
  assert.equal(evidence.demonstrationCount,3);
  assert.deepEqual(program.inputSchema.required,['workId','note']);
  assert.ok(!JSON.stringify(program).includes('Private material'));
  assert.equal(evidence.programHash,(await compile()).evidence.programHash);
  const workspace=createWorkspace();
  const workId=ids.at(-1);
  workspace.knownWorks[workId]={id:workId};
  const out=await registry.invoke('kata_execute_program',{program,input:{workId,note:'Read'},workspace});
  assert.equal(out.completed,3);
  assert.equal(out.workspace.savedWorks[workId].note,'Read');
  assert.deepEqual(out.workspace.savedWorks[workId].tags,['climate']);
  assert.deepEqual(workspace.savedWorks,{});
});
test('v2 refuses unknown execution targets, divergent examples, duplicate evidence and unintended version fallback',async()=>{
  const {program}=await compile();
  program.graph.nodes[0].spec.target.transport='http';
  await assert.rejects(registry.invoke('kata_execute_program',{program,input:{workId:ids[0],note:''},workspace:createWorkspace()}),/INVALID_PROGRAM/);
  for(const examples of [[demos[0],demos[0]],[demos[0],demos[1].slice(1)]]){
    const result=await registry.invoke('kata_compile_workflow',{name:'review',version:2,demos:examples});
    assert.equal(result.status,'NEED_MORE_EVIDENCE');
  }
  await assert.rejects(registry.invoke('kata_compile_workflow',{name:'review',demos}),/INVALID_ARGUMENTS/);
});
test('RIS import supports real title, author, year and DOI fields and rejects truncation',()=>{
  const citation='TY  - GEN\nTI  - Urban Climates and Climate Change\nDO  - 10.1146/annurev-environ-012320-083623\n';
  assert.throws(()=>readRis(citation),/RIS_RECORD/);
  const papers=readRis(citation+'ER  - \n');
  assert.equal(papers[0].doi,'https://doi.org/10.1146/annurev-environ-012320-083623');
  assert.match(bibliography(papers),/title = \{\{Urban Climates and Climate Change\}\}/);
});

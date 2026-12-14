import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {loadState,persistState,resetWorkspace} from '../src/app.js';

test('malformed saved research filters preserve the original workspace for recovery',()=>{
  const state=loadState({getItem:()=>null}).state;
  for(const filters of [{workTypes:'article'},{workTypes:[null]},{publicationYear:{from:2024,to:2020}}]){
    const raw=JSON.stringify({...state,searchMeta:{source:'openalex',filters}});
    const loaded=loadState({getItem:()=>raw});
    assert.equal(loaded.recoveryRaw,raw);
    assert.equal(loaded.state.searchMeta,null);
  }
});

test('workspace loading preserves malformed saved bytes for recovery export',()=>{
  const raw='{"workspace":broken bytes';
  const storage={getItem(){return raw;}};
  const loaded=loadState(storage);
  assert.equal(loaded.recoveryRaw,raw);
  assert.deepEqual(loaded.state.workspace,{version:1,knownWorks:{},savedWorks:{},runs:{},activity:[]});
});

test('workspace loading rejects and preserves valid JSON with an unsupported workspace shape',()=>{
  const raw=JSON.stringify({workspace:{version:99},automations:[],programs:[]});
  const loaded=loadState({getItem(){return raw;}});
  assert.equal(loaded.recoveryRaw,raw);
  assert.equal(loaded.state.workspace.version,1);
});

test('workspace persistence does not overwrite a damaged record while recovery is pending',()=>{
  let writes=0;
  const loaded=loadState({getItem(){return'{damaged';}});
  assert.equal(persistState(loaded.state,{setItem(){writes++;}},loaded.recoveryRaw),false);
  assert.equal(writes,0);
});

test('workspace loading accepts a complete version one saved state',()=>{
  const state={workspace:{version:1,knownWorks:{},savedWorks:{},runs:{},activity:[]},results:[],automations:[],programs:[],activity:[],demos:{A:[],B:[]}};
  assert.deepEqual(loadState({getItem(){return JSON.stringify(state);}}),{state:{...state,searchMeta:null,recording:null,lastQuery:'web agents'},recoveryRaw:null});
});

test('workspace persistence reports quota/storage failures without throwing',()=>{
  const state={workspace:{version:1,savedWorks:{}}};
  const storage={setItem(){throw new DOMException('Storage full','QuotaExceededError');}};
  assert.equal(persistState(state,storage),false);
});

test('workspace persistence stores the current state when browser storage is available',()=>{
  let saved=null;
  const storage={setItem(key,value){saved={key,value};}};
  const state={workspace:{version:1,savedWorks:{}}};
  assert.equal(persistState(state,storage),true);
  assert.deepEqual(saved,{key:'kata.v3.local',value:JSON.stringify(state)});
});

test('workspace persistence reports a throwing browser storage accessor without throwing',()=>{
  const state={workspace:{version:1,savedWorks:{}}};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new DOMException('Storage access denied','SecurityError');}});
  try{
    assert.equal(persistState(state),false);
  }finally{
    if(previous)Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  }
});

test('workspace reset requires explicit confirmation and reports storage failures',()=>{
  let value='saved workspace';
  const storage={removeItem(key){assert.equal(key,'kata.v3.local');value=null;}};
  assert.equal(resetWorkspace(false,storage),false);
  assert.equal(value,'saved workspace');
  assert.equal(resetWorkspace(true,storage),true);
  assert.equal(value,null);
  assert.equal(resetWorkspace(true,{removeItem(){throw new DOMException('Storage denied','SecurityError');}}),false);
});



test('an unread startup record stays protected when writable storage becomes available',()=>{
  // An existing directory cannot back Node's localStorage database. Its sessionStorage remains writable.
  execFileSync(process.execPath,['--experimental-webstorage','--localstorage-file=.','--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {loadState,persistState} from ${JSON.stringify(new URL('../src/app.js',import.meta.url).href)};
    const key='kata.v3.local';
    const saved=loadState(sessionStorage).state;
    saved.recording='B';
    assert.equal(persistState(saved,sessionStorage),true);
    const original=sessionStorage.getItem(key);
    const loaded=loadState();
    assert.equal(loaded.readUnavailable,true);
    assert.equal(loaded.recoveryRaw,null);
    assert.equal(persistState(loaded.state,sessionStorage,loaded.recoveryRaw,loaded.readUnavailable),false);
    assert.equal(sessionStorage.getItem(key),original);
    assert.equal(loadState(sessionStorage).state.recording,'B');
  `]);
});

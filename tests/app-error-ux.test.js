import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp,loadState} from '../src/app.js';

const GLOBALS=['window','location','history','localStorage','document','fetch'];
function installGlobal(name,value){Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});}
function jsonResponse(body,status=200){return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});}

test('activity UI hides unknown server error codes and sensitive details',async()=>{
  const previous=new Map(GLOBALS.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const listeners=new Map();let app;
  try{
    const state=loadState({getItem:()=>null}).state;
    state.automations.push({name:'Review',id:'review',trigger:'MANUAL',enabled:true});
    let raw=JSON.stringify(state),serverFailures=0;
    installGlobal('localStorage',{getItem(){return raw;},setItem(key,value){raw=value;}});
    installGlobal('location',{pathname:'/activity'});
    installGlobal('history',{pushState(){}});
    installGlobal('window',{addEventListener(){},removeEventListener(){},scrollTo(){}});
    installGlobal('document',{modelContext:{async registerTool(){}}});
    installGlobal('fetch',async(path)=>{
      if(path==='/api/health')return jsonResponse({ok:true});
      if(path==='/api/capabilities')return jsonResponse({ok:true,capabilities:{tools:[]}});
      if(path==='/api/invoke'){serverFailures++;return jsonResponse({ok:false,error:{code:'UPSTREAM_INTERNAL_FAILURE',details:{accessToken:'secret-value'}}},502);}
      throw new Error(`Unexpected request: ${path}`);
    });
    const root={innerHTML:'',addEventListener(type,listener){listeners.set(type,listener);}};
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));
    const button={dataset:{runAuto:'review'},matches:()=>false,hasAttribute:()=>false};
    await listeners.get('click')({target:{closest:()=>button}});
    assert.equal(serverFailures,1);
    assert.match(root.innerHTML,/Unexpected error\. Try again\./);
    assert.doesNotMatch(root.innerHTML,/UPSTREAM_INTERNAL_FAILURE|secret-value|accessToken/);
  }finally{
    app?.dispose();
    for(const name of GLOBALS){const descriptor=previous.get(name);if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  }
});

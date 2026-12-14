import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.js';

const GLOBALS=['window','location','history','localStorage','document','fetch'];
function installGlobal(name,value){Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});}
function jsonResponse(body){return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});}

test('research search and result-limit controls have visible associated labels',async()=>{
  const previous=new Map(GLOBALS.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  let app;
  try{
    installGlobal('localStorage',{getItem(){return null;},setItem(){}});
    installGlobal('location',{pathname:'/research'});
    installGlobal('history',{pushState(){}});
    installGlobal('window',{addEventListener(){},removeEventListener(){},scrollTo(){}});
    installGlobal('document',{modelContext:{async registerTool(){}}});
    installGlobal('fetch',async url=>{
      if(url==='/api/health')return jsonResponse({ok:true});
      if(url==='/api/capabilities')return jsonResponse({ok:true,capabilities:{tools:[]}});
      throw new Error(`Unexpected request: ${url}`);
    });
    const root={innerHTML:'',addEventListener(){}};
    app=createApp(root);
    await new Promise(resolve=>setImmediate(resolve));

    assert.match(root.innerHTML,/<label class="search-field">Research source<select id="research-source" name="source">/);
    assert.match(root.innerHTML,/<option value="both">OpenAlex and Crossref<\/option>/);
    assert.match(root.innerHTML,/<label class="search-field">Search terms<input id="research-query" name="query"/);
    assert.match(root.innerHTML,/<label class="search-field">Maximum results per source<select id="research-limit" name="limit"/);
    assert.match(root.innerHTML,/<button class="primary">Search<\/button>/);
  }finally{
    app?.dispose();
    for(const name of GLOBALS){
      const descriptor=previous.get(name);
      if(descriptor)Object.defineProperty(globalThis,name,descriptor);
      else delete globalThis[name];
    }
  }
});

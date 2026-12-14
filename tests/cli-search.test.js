import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';

const exec=promisify(execFile);
const cli=fileURLToPath(new URL('../bin/kata.mjs',import.meta.url));
const run=(args,env={})=>exec(process.execPath,[cli,...args],{env:{...process.env,KATA_TOKEN:'',...env},encoding:'utf8',timeout:15000,windowsHide:true});

test('CLI rejects ambiguous search options and unsupported filters before contacting a provider',async()=>{
  for(const [args,code] of [
    [['--source','both','--work-type','article'],'WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED'],
    [['--source','crossref','--from-year','2000','--to-year','2024'],'YEAR_FILTER_PROVIDER_UNSUPPORTED'],
    [['--from-year','2010'],'INVALID_YEAR_RANGE'],
    [['--from-year','2020','--to-year','2010'],'INVALID_YEAR_RANGE'],
    [['--work-type','article','--work-type','article'],'INVALID_WORK_TYPES'],
    [['--source','both','--source','openalex'],'DUPLICATE_OPTION'],
    [['--work-types','article'],'UNKNOWN_OPTION'],
    [['--source','unavailable'],'INVALID_SOURCE']
  ]){
    await assert.rejects(run(['search','climate change','--base','http://127.0.0.1:0',...args]),error=>
      error.code===2&&error.stderr.includes('KATA_ERROR '+code),code);
  }
});

test('CLI documents the local endpoint and requires explicit credential destination',async()=>{
  const {stdout}=await run(['--help']);
  assert.match(stdout,/http:\/\/127\.0\.0\.1:4173/);
  assert.match(stdout,/--work-type/);
  await assert.rejects(run(['health'],{KATA_TOKEN:randomUUID()}),error=>
    error.code===2&&error.stderr.includes('TOKEN_REQUIRES_EXPLICIT_BASE'));
});

test('CLI sends repeated work types, year bounds and the selected provider over HTTP',async t=>{
  const received=[];
  // A local request recorder observes only the wire contract. It supplies no research data.
  const server=createServer((req,res)=>{
    received.push(new URL(req.url,'http://127.0.0.1'));
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({
      ok:true,
      works:[],
      meta:{
        source:'openalex',
        filters:{publicationYear:{from:2019,to:2024},workTypes:['article','review']}
      }
    }));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  await run(['search','climate & health','--base',base,'--limit','15',
    '--source','openalex','--work-type','review','--work-type','article','--from-year','2019','--to-year','2024']);
  assert.equal(received.length,1);
  assert.equal(received[0].pathname,'/api/search');
  const params=received[0].searchParams;
  assert.equal(params.get('query'),'climate & health');
  assert.equal(params.get('limit'),'15');
  assert.equal(params.get('source'),'openalex');
  assert.equal(params.get('fromYear'),'2019');
  assert.equal(params.get('toYear'),'2024');
  assert.deepEqual(params.getAll('workType'),['article','review']);
});

test('CLI rejects filtered results from a legacy server that does not confirm applied filters',async t=>{
  const received=[];
  const server=createServer((req,res)=>{
    received.push(new URL(req.url,'http://127.0.0.1'));
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({
      ok:true,
      works:[],
      meta:{source:'openalex',count:0}
    }));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;

  await assert.rejects(
    run(['search','climate change','--base',base,'--source','openalex','--from-year','2020','--to-year','2024','--work-type','article']),
    error=>error.code===5&&
      error.stderr.includes('KATA_ERROR SEARCH_FILTER_PROVENANCE_MISMATCH')&&
      error.stderr.includes('The search server did not confirm the selected OpenAlex filters. Update the server and try again.')
  );
  assert.equal(received.length,1);
  assert.deepEqual(received[0].searchParams.getAll('workType'),['article']);
});

test('CLI keeps legacy unfiltered search responses compatible',async t=>{
  const server=createServer((_req,res)=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({
    ok:true,
    works:[],
    meta:{source:'openalex',count:0}
  })));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;

  const {stdout}=await run(['search','climate change','--base',base]);
  assert.match(stdout,/"source": "openalex"/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {searchOpenAlex} from '../lib/server/openalex.js';
import {searchCrossref} from '../lib/server/crossref.js';

const doi='10.7551/mitpress/15517.003.0003';
const cases=[
  ['OpenAlex',searchOpenAlex,429,0,'UPSTREAM_RATE_LIMITED'],
  ['OpenAlex',searchOpenAlex,503,1,'UPSTREAM_UNAVAILABLE'],
  ['Crossref',searchCrossref,429,0,'UPSTREAM_RATE_LIMITED'],
  ['Crossref',searchCrossref,503,0,'UPSTREAM_UNAVAILABLE'],
  ['Crossref',searchCrossref,404,0,null]
];

for(const [provider,search,status,retries,error] of cases){
  test(`${provider} releases unfinished HTTP ${status} bodies before returning or retrying`,async()=>{
    const responses=[],releasedBeforeRetry=[],closed=[];
    const server=createServer((_req,res)=>{
      closed.push(once(res,'close'));
      res.writeHead(status);
      res.flushHeaders();
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    try{
      const fetchImpl=async(_url,options)=>{
        if(responses.length)releasedBeforeRetry.push(responses.at(-1).bodyUsed);
        const response=await fetch(`http://127.0.0.1:${server.address().port}/`,options);
        responses.push(response);
        return response;
      };
      const result=search(doi,1,{fetchImpl,retries,retryDelayMs:0,timeoutMs:30_000});
      if(error)await assert.rejects(result,{message:error});
      else assert.deepEqual((await result).works,[]);
      assert.equal(responses.length,1+retries);
      assert.ok(releasedBeforeRetry.every(Boolean),'previous response still open at retry');
      assert.ok(responses.every(response=>response.bodyUsed),'connector returned with an unread body');
      await Promise.race([Promise.all(closed),new Promise((_,reject)=>{
        const timer=setTimeout(()=>reject(new Error('peer did not observe connection close')),3000);
        timer.unref();
      })]);
    }finally{
      const stopped=new Promise(resolve=>server.close(resolve));
      server.closeAllConnections();
      await stopped;
    }
  });
}

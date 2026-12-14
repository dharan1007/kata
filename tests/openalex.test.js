import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {buildOpenAlexUrl, searchOpenAlex} from '../lib/server/openalex.js';

test('OpenAlex URL uses WHATWG URL and clamps result limits',()=>{
 const u=buildOpenAlexUrl('web agents',999); assert.equal(u.searchParams.get('search'),'web agents'); assert.equal(u.searchParams.get('per-page'),'25');
});

test('OpenAlex rejects malformed work rows through its upstream error contract',async()=>{
 for(const work of [null,{id:'https://openalex.org/W1',authorships:{}}]){
  await assert.rejects(
   searchOpenAlex('malformed upstream row',1,{fetchImpl:async()=>Response.json({results:[work]})}),
   error=>error?.message==='UPSTREAM_INVALID_RESPONSE'
  );
 }
});

test('OpenAlex bounds streamed provider responses and preserves body cancellation and timeout',async()=>{
 const server=createServer((req,res)=>{
  if(req.url==='/oversize'){
   res.writeHead(200,{'content-type':'application/json'});
   res.end('x'.repeat(1_048_577));
  }else{
   res.writeHead(200,{'content-type':'application/json'});
   res.write('{');
  }
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin=`http://127.0.0.1:${server.address().port}`;
 const fetchPath=path=>async(_url,options)=>fetch(`${origin}${path}`,options);
 try{
  await assert.rejects(searchOpenAlex('oversize',1,{fetchImpl:fetchPath('/oversize')}),{message:'UPSTREAM_RESPONSE_TOO_LARGE'});
  await assert.rejects(searchOpenAlex('timeout',1,{fetchImpl:fetchPath('/stall'),timeoutMs:50}),{message:'UPSTREAM_TIMEOUT'});
  const controller=new AbortController();
  const pending=searchOpenAlex('cancel',1,{fetchImpl:async(_url,options)=>{const response=await fetch(`${origin}/stall`,options);controller.abort();return response;},signal:controller.signal});
  await assert.rejects(pending,{message:'REQUEST_CANCELLED'});
 }finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});

test('OpenAlex rejects malformed UTF-8 and stream failures distinctly',async()=>{
 await assert.rejects(searchOpenAlex('declared oversized',1,{fetchImpl:async()=>new Response('x',{headers:{'content-length':'1048577'}})}),{message:'UPSTREAM_RESPONSE_TOO_LARGE'});
 await assert.rejects(searchOpenAlex('bad encoding',1,{fetchImpl:async()=>new Response(Uint8Array.of(0xff))}),{message:'UPSTREAM_INVALID_RESPONSE'});
 const broken=()=>new Response(new ReadableStream({start(controller){controller.error(new Error('network lost'));}}));
 await assert.rejects(searchOpenAlex('broken stream',1,{fetchImpl:async()=>broken()}),{message:'UPSTREAM_UNAVAILABLE'});
});

test('OpenAlex uses exact DOI filtering for bare DOI and resolver inputs',()=>{
 const doi='10.1201/9781003561460-19';
 for(const query of [doi,`doi:${doi}`,`https://doi.org/${doi}`,`https://doi.org/${doi}?utm_source=example`,`https://doi.org/${doi}#metadata`,`DOI: https://doi.org/${doi}`]){
  const url=buildOpenAlexUrl(query,5);
  assert.equal(url.searchParams.get('filter'),`doi:${doi}`);
  assert.equal(url.searchParams.has('search'),false);
  assert.equal(url.searchParams.get('per-page'),'5');
 }
});

test('OpenAlex does not hammer the upstream after an explicit rate limit',async()=>{
 let n=0,sleeps=0; const fake=async()=>{n++; if(n===1)return new Response('{}',{status:429,headers:{'X-RateLimit-Reset':'45'}}); return Response.json({results:[{id:'https://openalex.org/W1',title:'X',publication_year:2026,cited_by_count:7,authorships:[{author:{display_name:'A'}}],doi:'https://doi.org/10.x'}]});};
 await assert.rejects(
  searchOpenAlex('x',1,{fetchImpl:fake,retryDelayMs:0,sleepImpl:async()=>{sleeps++;}}),
  error=>error?.message==='UPSTREAM_RATE_LIMITED'&&error?.details?.retryAfterSeconds===45
 );
 assert.equal(n,1);
 assert.equal(sleeps,0);
});

test('OpenAlex terminal rate limit preserves upstream retry guidance',async()=>{
 const fake=async()=>new Response('{}',{status:429,headers:{'X-RateLimit-Reset':'43200'}});
 await assert.rejects(
  searchOpenAlex('rate limited',1,{fetchImpl:fake,retries:0}),
  error=>error?.message==='UPSTREAM_RATE_LIMITED'&&error?.details?.retryAfterSeconds===43200
 );
});

test('OpenAlex prefers a valid Retry-After delta and preserves the distinct daily reset',async()=>{
 const fake=async()=>new Response('{}',{status:429,headers:{'Retry-After':'17','X-RateLimit-Reset':'43200'}});
 await assert.rejects(searchOpenAlex('rate limited',1,{fetchImpl:fake}),error=>{
  assert.equal(error?.message,'UPSTREAM_RATE_LIMITED');
  assert.deepEqual(error.details,{retryAfterSeconds:17,rateLimitResetSeconds:43200});
  return true;
 });
});

test('OpenAlex parses HTTP-date Retry-After and treats past dates as immediate guidance',async()=>{
 const future=new Date(Date.now()+60000).toUTCString();
 await assert.rejects(searchOpenAlex('date hint',1,{fetchImpl:async()=>new Response('{}',{status:429,headers:{'Retry-After':future}})}),error=>error?.message==='UPSTREAM_RATE_LIMITED'&&error?.details?.retryAfterSeconds>0&&error?.details?.retryAfterSeconds<=60);
 await assert.rejects(searchOpenAlex('past date',1,{fetchImpl:async()=>new Response('{}',{status:429,headers:{'Retry-After':'Thu, 01 Jan 1970 00:00:00 GMT'}})}),error=>error?.details?.retryAfterSeconds===0);
});

test('OpenAlex ignores malformed or unsafe Retry-After values and safely falls back to reset',async()=>{
 for(const retryAfter of ['1/2/2030','9007199254740992','-1','Wed, 32 Jan 2025 00:00:00 GMT']){
  await assert.rejects(searchOpenAlex('bad hint',1,{fetchImpl:async()=>new Response('{}',{status:429,headers:{'Retry-After':retryAfter,'X-RateLimit-Reset':'22'}})}),error=>error?.details?.retryAfterSeconds===22);
 }
 await assert.rejects(searchOpenAlex('unsafe reset',1,{fetchImpl:async()=>new Response('{}',{status:429,headers:{'Retry-After':'999999999999999999999','X-RateLimit-Reset':'999999999999999999999'}})}),error=>error?.message==='UPSTREAM_RATE_LIMITED'&&error?.details===undefined);
});

test('OpenAlex stays keyless even if a paid API key is configured',async()=>{
 let seenUrl=null,seenHeaders=null;
 const fake=async(_url,options={})=>{
  seenUrl=new URL(_url);
  seenHeaders=options.headers;
  return Response.json({results:[{id:'https://openalex.org/W2',title:'Authenticated',publication_year:2026,cited_by_count:2,authorships:[]}]},{headers:{
   'X-RateLimit-Limit':'10000',
   'X-RateLimit-Remaining':'8766',
   'X-RateLimit-Credits-Used':'1',
   'X-RateLimit-Reset':'43200'
  }});
 };
 const previous=process.env.OPENALEX_API_KEY;
 process.env.OPENALEX_API_KEY='must-not-be-forwarded';
 let out;
 try{out=await searchOpenAlex('auth',1,{fetchImpl:fake,apiKey:'also-must-not-be-forwarded'});}
 finally{if(previous===undefined)delete process.env.OPENALEX_API_KEY;else process.env.OPENALEX_API_KEY=previous;}
 assert.equal(seenHeaders.Authorization,undefined);
 assert.equal(seenUrl.searchParams.has('api_key'),false);
 assert.deepEqual(out.meta.rateLimit,{limit:10000,remaining:8766,creditsUsed:1,resetSeconds:43200});
});

test('OpenAlex retries transient failures with exponential backoff',async()=>{
 let attempts=0;const delays=[];
 const fake=async()=>{attempts++;if(attempts<=3)return new Response('{}',{status:500});return Response.json({results:[]});};
 const out=await searchOpenAlex('backoff',1,{fetchImpl:fake,retries:3,retryDelayMs:100,sleepImpl:async ms=>{delays.push(ms);}});
 assert.equal(attempts,4);
 assert.deepEqual(delays,[100,200,400]);
 assert.equal(out.meta.source,'openalex');
});

test('OpenAlex cancellation interrupts retry backoff before another upstream request',async()=>{
 const controller=new AbortController(); let attempts=0;
 const fake=async()=>{attempts++; if(attempts===1){queueMicrotask(()=>controller.abort()); return new Response('{}',{status:503});} return Response.json({results:[]});};
 await assert.rejects(
  searchOpenAlex('cancel backoff',1,{fetchImpl:fake,retries:1,retryDelayMs:10,signal:controller.signal}),
  error=>error?.message==='REQUEST_CANCELLED'
 );
 assert.equal(attempts,1);
});

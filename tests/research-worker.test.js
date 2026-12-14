import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SqliteResearchScheduler} from '../lib/runtime/sqlite-research-scheduler.js';

const BASE='2026-12-14T00:00:00.000Z';
const dueAt='2026-12-14T01:00:00.000Z';
function temporary(){const dir=mkdtempSync(join(tmpdir(),'kata-research-worker-'));return {dir,filename:join(dir,'worker.sqlite')};}
function dateClock(value){return ()=>value.current;}

test('adapter output and occurrence identity survive restart without repeating successes',async()=>{
  const {dir,filename}=temporary(),clock={current:BASE},calls=[];
  const search=async(query,limit,source)=>{calls.push({query,limit,source});return {works:[{id:'W3049727136',title:'Urban Climates and Climate Change'}],meta:{source:source,query,count:1}};};
  try{
    let scheduler=new SqliteResearchScheduler({filename,search,clock:dateClock(clock)});
    scheduler.schedule({id:'agent-research',query:'agent research methods',intervalMs:3_600_000,source:'openalex',limit:5});
    assert.deepEqual(await scheduler.runDue(),[]);
    clock.current=dueAt;
    const ran=await scheduler.runDue();assert.equal(ran.length,1);assert.equal(ran[0].status,'succeeded');assert.equal(ran[0].result.works[0].id,'W3049727136');
    scheduler.close();

    scheduler=new SqliteResearchScheduler({filename,search,clock:dateClock(clock)});
    assert.equal(scheduler.listResults({id:'agent-research'})[0].result.meta.query,'agent research methods');
    assert.deepEqual(await scheduler.runDue(),[]);
    assert.equal(calls.length,1);
    scheduler.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('concurrent workers claim a due occurrence once and coalesce missed intervals',async()=>{
  const {dir,filename}=temporary(),clock={current:BASE};
  try{
    const first=new SqliteResearchScheduler({filename,search:async()=>({works:[],meta:{}}),clock:dateClock(clock)});
    const second=new SqliteResearchScheduler({filename,search:async()=>({works:[],meta:{}}),clock:dateClock(clock)});
    first.schedule({id:'weekly-review',query:'actual published research',intervalMs:3_600_000});
    clock.current='2026-12-14T03:30:00.000Z';
    const processed=await Promise.all([first.runDue(),second.runDue()]);
    const claimed=processed.flat();assert.equal(claimed.length,1);assert.equal(claimed[0].coalescedCount,2);
    assert.deepEqual(await first.runDue(),[]);assert.deepEqual(await second.runDue(),[]);
    first.close();second.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('expired work can be reclaimed, while an old lease holder cannot commit stale results',async()=>{
  const {dir,filename}=temporary(),clock={current:BASE};
  let releaseSearch,searchStarted;
  const blockedSearch=new Promise(resolve=>{releaseSearch=resolve;});
  const started=new Promise(resolve=>{searchStarted=resolve;});
  try{
    const first=new SqliteResearchScheduler({filename,clock:dateClock(clock),leaseMs:3_000,search:async()=>{searchStarted();return blockedSearch;}});
    const second=new SqliteResearchScheduler({filename,clock:dateClock(clock),leaseMs:3_000,search:async()=>({works:[{id:'provider-work'}],meta:{source:'openalex'}})});
    first.schedule({id:'lease-recovery',query:'a bounded real query',intervalMs:60_000});
    clock.current='2026-12-14T00:01:00.000Z';
    const original=first.runDue();await started;
    clock.current='2026-12-14T00:01:04.000Z';
    const [recovered]=await second.runDue();assert.equal(recovered.status,'succeeded');assert.equal(recovered.attempt,2);
    releaseSearch({works:[{id:'stale-provider-work'}],meta:{source:'openalex'}});
    await assert.rejects(original,/WORKER_LEASE_LOST/);
    assert.equal(first.listResults({id:'lease-recovery'})[0].result.works[0].id,'provider-work');
    first.close();second.close();
  }finally{releaseSearch?.({works:[],meta:{}});rmSync(dir,{recursive:true,force:true});}
});

test('provider failures persist as failures and are not reported as successful empty results',async()=>{
  const {dir,filename}=temporary(),clock={current:BASE};
  try{
    const scheduler=new SqliteResearchScheduler({filename,clock:dateClock(clock),search:async()=>{throw new Error('UPSTREAM_RATE_LIMITED');}});
    scheduler.schedule({id:'rate-limited-query',query:'provider-backed search',intervalMs:60_000});
    clock.current='2026-12-14T00:01:00.000Z';
    const [failure]=await scheduler.runDue();assert.equal(failure.status,'failed');assert.equal(failure.errorCode,'UPSTREAM_RATE_LIMITED');
    assert.deepEqual(await scheduler.runDue(),[]);
    scheduler.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('immediate first run is opt-in and subsequent work stays on the configured interval',async()=>{
  const {dir,filename}=temporary(),clock={current:BASE};
  try{
    const scheduler=new SqliteResearchScheduler({filename,clock:dateClock(clock),search:async()=>({works:[],meta:{source:'openalex'}})});
    const schedule=scheduler.schedule({id:'run-now',query:'an actual research query',intervalMs:60_000,runImmediately:true});
    assert.equal(schedule.nextRunAt,BASE);
    const [first]=await scheduler.runDue();assert.equal(first.status,'succeeded');
    assert.equal(scheduler.getSchedule('run-now').nextRunAt,'2026-12-14T00:01:00.000Z');
    assert.deepEqual(await scheduler.runDue(),[]);
    scheduler.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('schedule inputs are bounded, IDs cannot be replaced, and disable preserves history',()=>{
  const {dir,filename}=temporary(),clock={current:BASE};
  try{
    const scheduler=new SqliteResearchScheduler({filename,clock:dateClock(clock),search:async()=>({works:[],meta:{}})});
    assert.throws(()=>scheduler.schedule({id:'bad id',query:'query',intervalMs:60_000}),/WORKER_SCHEDULE_ID_INVALID/);
    assert.throws(()=>scheduler.schedule({id:'bad-query',query:'x'.repeat(241),intervalMs:60_000}),/WORKER_QUERY_INVALID/);
    scheduler.schedule({id:'retained',query:'query',intervalMs:60_000});
    assert.throws(()=>scheduler.schedule({id:'retained',query:'replace me',intervalMs:60_000}),/WORKER_SCHEDULE_ALREADY_EXISTS/);
    assert.equal(scheduler.disable('retained').enabled,false);
    assert.equal(scheduler.listSchedules()[0].query,'query');
    scheduler.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});

import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {searchResearch} from '../server/research-search.js';

import {createWorkspace} from '../server/engine.js';
import {executeResearchProgram} from '../server/research-program.js';
import {validateResearchGraph} from '../shared/research-graph.js';
import {verifyKirProgram} from '../verifier/index.js';

const ID=/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
const SOURCES=new Set(['openalex','crossref','both']);
const MAX_QUERY_BYTES=240;
const MAX_RESULT_BYTES=8*1024*1024;
const MAX_LEASE_MS=15*60*1000;

function fail(code){const error=new Error(code);error.code=code;throw error;}
function json(value,limit,code){let text;try{text=JSON.stringify(value);}catch{fail(code);}if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>limit)fail(code);return text;}
function parsedTime(value,code){const time=Date.parse(value);if(!Number.isFinite(time))fail(code);return time;}
function validId(value){if(typeof value!=='string'||!ID.test(value))fail('WORKER_SCHEDULE_ID_INVALID');return value;}
function validQuery(value){if(typeof value!=='string'||!value.trim()||Buffer.byteLength(value.trim(),'utf8')>MAX_QUERY_BYTES)fail('WORKER_QUERY_INVALID');return value.trim();}
function validSource(value){if(!SOURCES.has(value))fail('WORKER_SOURCE_INVALID');return value;}
function validLimit(value){if(!Number.isInteger(value)||value<1||value>25)fail('WORKER_LIMIT_INVALID');return value;}
function validInterval(value){if(!Number.isSafeInteger(value)||value<60_000||value>365*24*60*60*1000)fail('WORKER_INTERVAL_INVALID');return value;}
function safeErrorCode(error){
  const candidate=typeof error?.code==='string'?error.code:error?.message;
  return typeof candidate==='string'&&/^[A-Z][A-Z0-9_:-]{0,127}$/.test(candidate)?candidate:'WORKER_SEARCH_FAILED';
}
// Workers can only change their own per-occurrence library. A selected paper is
// the only runtime variable. Never follow arbitrary service or browser targets.
export function inspectWorkerProgram(program){
  const steps=validateResearchGraph(program);
  if(!verifyKirProgram(program).ok||program.inputSchema.required.length!==1||
    program.inputSchema.required[0]!=='workId'||steps[0].kind!=='SAVE_WORK'||
    steps.some(s=>s.kind==='SET_NOTE'||s.args.workId?.$param!=='workId'))fail('WORKER_PROGRAM_UNSUPPORTED');
  const bytes=json(program,262144,'WORKER_PROGRAM_TOO_LARGE');
  return {name:program.name,sha256:createHash('sha256').update(bytes).digest('hex'),steps};
}

function runProgram(output,definition){
  if(output?.meta?.partial)fail('WORKER_PROVIDER_PARTIAL');
  if(!Array.isArray(output?.works)||output.works.length>50)fail('WORKER_INVALID_RESULT');
  const program=JSON.parse(definition.program_json);
  const {sha256,name}=inspectWorkerProgram(program);
  if(sha256!==definition.program_sha256)fail('WORKER_PROGRAM_CHANGED');
  let workspace=createWorkspace(),completed=0;
  for(const paper of output.works){
    if(typeof paper?.id!=='string'||Object.hasOwn(workspace.knownWorks,paper.id))fail('WORKER_INVALID_RESULT');
    Object.defineProperty(workspace.knownWorks,paper.id,{value:paper,writable:true,configurable:true,enumerable:true});
    const out=executeResearchProgram(program,{workId:paper.id},workspace);
    if(!Object.hasOwn(out.workspace.savedWorks,paper.id))fail('WORKER_SAVE_NOT_CONFIRMED');
    workspace=out.workspace;completed+=out.completed;
  }
  return {...output,workflow:{name,sha256,completed,workspace}};
}

function safeResult(row){
  return {
    id:Number(row.id),scheduleId:row.schedule_id,occurrenceAt:row.occurrence_at,
    status:row.status,attempt:Number(row.attempt),coalescedCount:Number(row.coalesced_count),
    startedAt:row.started_at,finishedAt:row.finished_at,
    ...(row.output_json?{result:JSON.parse(row.output_json)}:{}),
    ...(row.error_code?{errorCode:row.error_code}:{}),
  };
}

export class SqliteResearchScheduler{
  constructor({filename,search=searchResearch,authorize=()=>true,clock=()=>new Date().toISOString(),leaseMs=120_000}={}){
    if(typeof filename!=='string'||!filename)fail('WORKER_DATABASE_REQUIRED');
    if(typeof search!=='function')fail('WORKER_SEARCH_REQUIRED');
    if(typeof clock!=='function')fail('WORKER_CLOCK_REQUIRED');
    if(!Number.isSafeInteger(leaseMs)||leaseMs<3_000||leaseMs>MAX_LEASE_MS)fail('WORKER_LEASE_INVALID');
    if(typeof authorize!=='function')fail('WORKER_AUTHORITY_REQUIRED');
    this.authorize=authorize;
    this.filename=filename;
    this.clock=clock;
    this.search=search;
    this.leaseMs=leaseMs;
    if(filename!==':memory:')mkdirSync(dirname(resolve(filename)),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(filename);
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS kata_worker_schedules(
        id TEXT PRIMARY KEY,
        query TEXT NOT NULL,
        source TEXT NOT NULL CHECK(source IN ('openalex','crossref','both')),
        result_limit INTEGER NOT NULL CHECK(result_limit BETWEEN 1 AND 25),
        interval_ms INTEGER NOT NULL CHECK(interval_ms BETWEEN 60000 AND 31536000000),
        next_run_at TEXT NOT NULL,
        enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS kata_worker_programs_v1(
        schedule_id TEXT PRIMARY KEY REFERENCES kata_worker_schedules(id),
        program_json TEXT NOT NULL,
        program_sha256 TEXT NOT NULL CHECK(length(program_sha256)=64)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS kata_worker_occurrences(
        id INTEGER PRIMARY KEY,
        schedule_id TEXT NOT NULL REFERENCES kata_worker_schedules(id),
        occurrence_at TEXT NOT NULL,
        coalesced_count INTEGER NOT NULL DEFAULT 0 CHECK(coalesced_count>=0),
        status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed')),
        attempt INTEGER NOT NULL CHECK(attempt>=1),
        lease_token TEXT,
        lease_until TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        output_json TEXT,
        error_code TEXT,
        UNIQUE(schedule_id,occurrence_at)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS kata_worker_due_idx ON kata_worker_schedules(enabled,next_run_at,id);
      CREATE INDEX IF NOT EXISTS kata_worker_lease_idx ON kata_worker_occurrences(status,lease_until,id);
      CREATE INDEX IF NOT EXISTS kata_worker_results_idx ON kata_worker_occurrences(schedule_id,occurrence_at DESC);
    `);
  }

  #now(){const value=this.clock();if(typeof value!=='string')fail('WORKER_CLOCK_INVALID');parsedTime(value,'WORKER_CLOCK_INVALID');return value;}
  #transaction(work){this.db.exec('BEGIN IMMEDIATE');try{const result=work();this.db.exec('COMMIT');return result;}catch(error){try{this.db.exec('ROLLBACK');}catch{}throw error;}}

  schedule({id,query,intervalMs,source='openalex',limit=8,runImmediately=false,program,approvedSha256}={}){
    id=validId(id);query=validQuery(query);intervalMs=validInterval(intervalMs);source=validSource(source);limit=validLimit(limit);
    if(typeof runImmediately!=='boolean')fail('WORKER_RUN_IMMEDIATELY_INVALID');
    const createdAt=this.#now(),nextRunAt=new Date(parsedTime(createdAt,'WORKER_CLOCK_INVALID')+(runImmediately?0:intervalMs)).toISOString();
    const reviewed=program===undefined?null:inspectWorkerProgram(program);
    if((reviewed&&reviewed.sha256!==approvedSha256)||(!reviewed&&approvedSha256!==undefined))fail('WORKER_PROGRAM_APPROVAL_REQUIRED');
    try{
      this.#transaction(()=>{
      this.db.prepare('INSERT INTO kata_worker_schedules(id,query,source,result_limit,interval_ms,next_run_at,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)')
        .run(id,query,source,limit,intervalMs,nextRunAt,createdAt,createdAt);
      if(reviewed)this.db.prepare('INSERT INTO kata_worker_programs_v1 VALUES(?,?,?)').run(id,JSON.stringify(program),reviewed.sha256);
      });
    }catch(error){if(String(error?.message).includes('UNIQUE'))fail('WORKER_SCHEDULE_ALREADY_EXISTS');throw error;}
    return this.getSchedule(id);
  }

  disable(id){
    id=validId(id);const updatedAt=this.#now();
    const result=this.#transaction(()=>{
      const change=this.db.prepare('UPDATE kata_worker_schedules SET enabled=0,updated_at=? WHERE id=? AND enabled=1').run(updatedAt,id);
      this.db.prepare("UPDATE kata_worker_occurrences SET status='failed',error_code='WORKER_DISABLED',finished_at=?,lease_token=NULL,lease_until=NULL WHERE schedule_id=? AND status='running'").run(updatedAt,id);
      return change;
    });
    if(Number(result.changes)!==1){if(!this.db.prepare('SELECT 1 AS found FROM kata_worker_schedules WHERE id=?').get(id))fail('WORKER_SCHEDULE_NOT_FOUND');}
    return this.getSchedule(id);
  }

  resume(id){
    id=validId(id);
    const updatedAt=this.#now();
    this.db.prepare('UPDATE kata_worker_schedules SET enabled=1,updated_at=? WHERE id=? AND enabled=0').run(updatedAt,id);
    return this.getSchedule(id);
  }

  getSchedule(id){
    id=validId(id);const row=this.db.prepare('SELECT * FROM kata_worker_schedules WHERE id=?').get(id);
    if(!row)fail('WORKER_SCHEDULE_NOT_FOUND');
    const program=this.db.prepare('SELECT program_sha256 AS sha256 FROM kata_worker_programs_v1 WHERE schedule_id=?').get(id);
    return {...(program?{programSha256:program.sha256}:{}),id:row.id,query:row.query,source:row.source,limit:Number(row.result_limit),intervalMs:Number(row.interval_ms),nextRunAt:row.next_run_at,enabled:Boolean(row.enabled),createdAt:row.created_at,updatedAt:row.updated_at};
  }

  listSchedules(){return this.db.prepare('SELECT id FROM kata_worker_schedules ORDER BY id').all().map(row=>this.getSchedule(row.id));}

  listResults({id,limit=20}={}){
    if(!Number.isInteger(limit)||limit<1||limit>100)fail('WORKER_RESULTS_LIMIT_INVALID');
    if(id!==undefined)id=validId(id);
    const rows=id===undefined
      ?this.db.prepare('SELECT * FROM kata_worker_occurrences ORDER BY occurrence_at DESC,id DESC LIMIT ?').iterate(limit)
      :this.db.prepare('SELECT * FROM kata_worker_occurrences WHERE schedule_id=? ORDER BY occurrence_at DESC,id DESC LIMIT ?').iterate(id,limit);
    const data=[];let bytes=0;
    for(const row of rows){
      bytes+=Buffer.byteLength(row.output_json??'');
      if(bytes>32*1024*1024)fail('WORKER_NARROW_RESULTS_LIMIT');
      data.push(safeResult(row));
    }
    return data;
  }

  #claim(now){
    const nowMs=parsedTime(now,'WORKER_CLOCK_INVALID');
    return this.#transaction(()=>{
      const expired=this.db.prepare("SELECT o.*,s.query,s.source,s.result_limit FROM kata_worker_occurrences o JOIN kata_worker_schedules s ON s.id=o.schedule_id WHERE s.enabled=1 AND o.status='running' AND o.lease_until<=? ORDER BY o.lease_until,o.id LIMIT 1").get(now);
      const token=randomUUID(),leaseUntil=new Date(nowMs+this.leaseMs).toISOString();
      if(expired){
        const changed=this.db.prepare("UPDATE kata_worker_occurrences SET lease_token=?,lease_until=?,attempt=attempt+1,started_at=? WHERE id=? AND status='running' AND lease_until<=?").run(token,leaseUntil,now,expired.id,now);
        if(Number(changed.changes)!==1)return null;
        return {id:Number(expired.id),scheduleId:expired.schedule_id,occurrenceAt:expired.occurrence_at,coalescedCount:Number(expired.coalesced_count),attempt:Number(expired.attempt)+1,query:expired.query,source:expired.source,limit:Number(expired.result_limit),token};
      }
      const schedule=this.db.prepare('SELECT * FROM kata_worker_schedules WHERE enabled=1 AND next_run_at<=? ORDER BY next_run_at,id LIMIT 1').get(now);
      if(!schedule)return null;
      const plannedMs=parsedTime(schedule.next_run_at,'WORKER_SCHEDULE_TIME_INVALID');
      const missed=Math.floor(Math.max(0,nowMs-plannedMs)/Number(schedule.interval_ms));
      const nextRunAt=new Date(plannedMs+(missed+1)*Number(schedule.interval_ms)).toISOString();
      const occurrence=this.db.prepare("INSERT INTO kata_worker_occurrences(schedule_id,occurrence_at,coalesced_count,status,attempt,lease_token,lease_until,started_at) VALUES(?,?,?,'running',1,?,?,?)").run(schedule.id,schedule.next_run_at,missed,token,leaseUntil,now);
      this.db.prepare('UPDATE kata_worker_schedules SET next_run_at=?,updated_at=? WHERE id=? AND enabled=1').run(nextRunAt,now,schedule.id);
      return {id:Number(occurrence.lastInsertRowid),scheduleId:schedule.id,occurrenceAt:schedule.next_run_at,coalescedCount:missed,attempt:1,query:schedule.query,source:schedule.source,limit:Number(schedule.result_limit),token};
    });
  }

  #renew(claim){
    const now=this.#now(),leaseUntil=new Date(parsedTime(now,'WORKER_CLOCK_INVALID')+this.leaseMs).toISOString();
    const result=this.db.prepare("UPDATE kata_worker_occurrences SET lease_until=? WHERE id=? AND status='running' AND lease_token=? AND lease_until>?").run(leaseUntil,claim.id,claim.token,now);
    if(Number(result.changes)!==1)fail('WORKER_LEASE_LOST');
  }

  #finish(claim,{outputJson=null,errorCode=null}){
    const finishedAt=this.#now();
    const result=this.db.prepare("UPDATE kata_worker_occurrences SET status=?,finished_at=?,output_json=?,error_code=?,lease_token=NULL,lease_until=NULL WHERE id=? AND status='running' AND lease_token=? AND lease_until>?")
      .run(errorCode?'failed':'succeeded',finishedAt,outputJson,errorCode,claim.id,claim.token,finishedAt);
    if(Number(result.changes)!==1)fail('WORKER_LEASE_LOST');
    this.db.prepare("DELETE FROM kata_worker_occurrences WHERE schedule_id=? AND status!='running' AND id NOT IN (SELECT id FROM kata_worker_occurrences WHERE schedule_id=? AND status!='running' ORDER BY occurrence_at DESC LIMIT 100)").run(claim.scheduleId,claim.scheduleId);
    return safeResult(this.db.prepare('SELECT * FROM kata_worker_occurrences WHERE id=?').get(claim.id));
  }

  async #execute(claim){
    const controller=new AbortController();let leaseError=null;
    const heartbeat=setInterval(()=>{try{this.#renew(claim);}catch(error){leaseError=error;controller.abort();}},Math.max(1000,Math.floor(this.leaseMs/3)));
    heartbeat.unref?.();
    try{
      if(this.authorize(claim.scheduleId)!==true)fail('WORKER_PERMISSION_REVOKED');
      const definition=this.db.prepare('SELECT program_json,program_sha256 FROM kata_worker_programs_v1 WHERE schedule_id=?').get(claim.scheduleId);
      if(definition&&inspectWorkerProgram(JSON.parse(definition.program_json)).sha256!==definition.program_sha256)fail('WORKER_PROGRAM_CHANGED');
      const output=await this.search(claim.query,claim.limit,claim.source,{signal:controller.signal});
      if(leaseError)throw leaseError;
      if(this.authorize(claim.scheduleId)!==true)fail('WORKER_PERMISSION_REVOKED');
      const outputJson=json(definition?runProgram(output,definition):output,MAX_RESULT_BYTES,'WORKER_RESULT_TOO_LARGE');
      return this.#finish(claim,{outputJson});
    }catch(error){
      const row=this.db.prepare('SELECT * FROM kata_worker_occurrences WHERE id=?').get(claim.id);
      if(row?.error_code==='WORKER_DISABLED')return safeResult(row);
      if(leaseError)throw leaseError;
      return this.#finish(claim,{errorCode:safeErrorCode(error)});
    }finally{clearInterval(heartbeat);}
  }

  async runDue({maxOccurrences=100}={}){
    if(!Number.isInteger(maxOccurrences)||maxOccurrences<1||maxOccurrences>1000)fail('WORKER_BATCH_LIMIT_INVALID');
    const completed=[];
    let retained=0;
    for(let count=0;count<maxOccurrences&&retained<16*1024*1024;count++){
      const claim=this.#claim(this.#now());if(!claim)break;
      const receipt=await this.#execute(claim);
      retained+=Buffer.byteLength(JSON.stringify(receipt));
      completed.push(receipt);
    }
    return completed;
  }

  close(){this.db.close();}
}

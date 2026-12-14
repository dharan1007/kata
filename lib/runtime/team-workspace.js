import {createHash,randomUUID,X509Certificate} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {inspectWorkerProgram,SqliteResearchScheduler} from './sqlite-research-scheduler.js';

const ROLES=new Set(['viewer','editor','approver','administrator']);
const NAME=/^[a-z][a-z0-9-]{0,39}$/;
function deny(reason){throw new Error(reason);}
function checkName(name){if(!NAME.test(name)||typeof name!=='string')deny('INVALID_TEAM_NAME');return name;}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const iso=()=>new Date().toISOString();
export function certificateIdentity(bytes){
  const cert=new X509Certificate(bytes);
  if(cert.ca||Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())deny('INVALID_CLIENT_CERTIFICATE');
  return {fingerprint:cert.fingerprint256,expiresAt:new Date(cert.validTo).toISOString()};
}

// An operator chooses one organization at process startup. HTTP requests cannot
// choose a database file or supply the principal. TLS validates the client chain.
export class TeamWorkspace{
  constructor({directory,organization}){
    this.org=checkName(organization);
    const folder=join(resolve(directory),this.org);
    mkdirSync(folder,{recursive:true,mode:0o700});
    this.db=new DatabaseSync(join(folder,'authority.sqlite'));
    this.db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS members(fingerprint TEXT PRIMARY KEY,role TEXT NOT NULL,expires TEXT NOT NULL,revision TEXT NOT NULL) STRICT',
      'CREATE TABLE IF NOT EXISTS decisions(id INTEGER PRIMARY KEY,at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,subject TEXT NOT NULL,digest TEXT) STRICT',
      'CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY,owner TEXT NOT NULL,owner_revision TEXT NOT NULL,digest TEXT NOT NULL,definition TEXT NOT NULL,reviewer TEXT,review_revision TEXT,enabled INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL) STRICT'
    ].join(';'));
    this.scheduler=new SqliteResearchScheduler({
      filename:join(folder,'runs.sqlite'),
      authorize:id=>this.permitted(id)
    });
  }

  atomic(fn){
    this.db.exec('BEGIN IMMEDIATE');
    try{const value=fn();this.db.exec('COMMIT');return value;}
    catch(error){this.db.exec('ROLLBACK');throw error;}
  }

  audit(actor,action,subject,hash=null){
    this.db.prepare('INSERT INTO decisions(at,actor,action,subject,digest) VALUES(?,?,?,?,?)').run(iso(),actor,action,subject,hash);
  }

  require(actor,roles){
    const row=this.db.prepare('SELECT * FROM members WHERE fingerprint=? AND expires>?').get(actor,iso());
    if(!row||!roles.includes(row.role))deny('FORBIDDEN');
    return row;
  }

  bootstrap(bytes){
    const admin=certificateIdentity(bytes);
    return this.atomic(()=>{
      if(this.db.prepare('SELECT 1 FROM members LIMIT 1').get())deny('ALREADY_INITIALIZED');
      this.db.prepare('INSERT INTO members VALUES(?,?,?,?)').run(admin.fingerprint,'administrator',admin.expiresAt,randomUUID());
      this.audit(admin.fingerprint,'initialize',this.org);
      return {organization:this.org,administrator:admin.fingerprint};
    });
  }

  changeMember(actor,{certificate,role,fingerprint}){
    let id;
    this.atomic(()=>{
      this.require(actor,['administrator']);
      const client=role==='remove'?null:certificateIdentity(certificate);
      id=client?.fingerprint??fingerprint;
      if(typeof id!=='string'||id===actor)deny('FORBIDDEN');
      if(role==='remove'){
        if(!this.db.prepare('DELETE FROM members WHERE fingerprint=?').run(id).changes)deny('MEMBER_NOT_FOUND');
      }else{
        if(!ROLES.has(role))deny('INVALID_ROLE');
        this.db.prepare('INSERT OR REPLACE INTO members VALUES(?,?,?,?)').run(id,role,client.expiresAt,randomUUID());
      }
      this.db.prepare('UPDATE proposals SET enabled=0 WHERE owner=? OR reviewer=?').run(id,id);
      this.audit(actor,'membership.'+role,id);
    });
    this.reconcile();
    return {fingerprint:id,role};
  }

  propose(actor,{name,query,source,limit,everyMinutes,program}){
    return this.atomic(()=>{
      const member=this.require(actor,['editor']);
      checkName(name);
      if(typeof query!=='string'||!query.trim()||Buffer.byteLength(query)>240||
        !['crossref','openalex','both'].includes(source)||!Number.isInteger(limit)||limit<1||limit>25||
        !Number.isSafeInteger(everyMinutes)||everyMinutes<15||everyMinutes>525600)deny('INVALID_DEFINITION');
      const {sha256}=inspectWorkerProgram(program);
      if(this.db.prepare('SELECT count(*) AS n FROM proposals WHERE owner=? AND reviewer IS NULL').get(actor).n>=32)deny('DRAFT_LIMIT');
      const definition={name,query,source,limit,everyMinutes,program,sha256};
      const hash=digest(definition),id='job-'+randomUUID();
      this.db.prepare('INSERT INTO proposals(id,owner,owner_revision,digest,definition,created) VALUES(?,?,?,?,?,?)')
        .run(id,actor,member.revision,hash,JSON.stringify(definition),iso());
      this.audit(actor,'propose',id,hash);
      return {id,digest:hash};
    });
  }

  permitted(id){
    const row=this.db.prepare('SELECT * FROM proposals WHERE id=? AND enabled=1').get(id);
    if(!row||row.owner===row.reviewer)return false;
    const definition=JSON.parse(row.definition);
    if(digest(definition)!==row.digest)return false;
    try{
      if(this.require(row.owner,['editor']).revision!==row.owner_revision||
        this.require(row.reviewer,['approver']).revision!==row.review_revision)return false;
      const job=this.scheduler.getSchedule(id);
      return job.query===definition.query.trim()&&job.source===definition.source&&job.limit===definition.limit&&
        job.intervalMs===definition.everyMinutes*60000&&job.programSha256===definition.sha256;
    }catch{return false;}
  }

  approve(actor,{id,digest:expected}){
    return this.atomic(()=>{
      const member=this.require(actor,['approver']);
      const row=this.db.prepare('SELECT * FROM proposals WHERE id=?').get(id);
      if(!row||row.owner===actor||row.reviewer||row.digest!==expected)deny('STALE_REVIEW');
      const definition=JSON.parse(row.definition);
      if(digest(definition)!==expected||this.require(row.owner,['editor']).revision!==row.owner_revision)deny('STALE_REVIEW');
      if(this.db.prepare('SELECT count(*) AS n FROM proposals WHERE enabled=1').get().n>=25)deny('ACTIVE_LIMIT');
      // An orphan after a crash remains unauthorized. Matching re-approval is safe.
      const existing=this.scheduler.listSchedules().find(s=>s.id===id);
      if(!existing)this.scheduler.schedule({id,query:definition.query,source:definition.source,limit:definition.limit,
        intervalMs:definition.everyMinutes*60000,program:definition.program,approvedSha256:definition.sha256});
      else this.scheduler.resume(id);
      this.db.prepare('UPDATE proposals SET reviewer=?,review_revision=?,enabled=1 WHERE id=?').run(actor,member.revision,id);
      if(!this.permitted(id))deny('STALE_REVIEW');
      this.audit(actor,'approve',id,expected);
      return {id,enabled:true,digest:expected};
    });
  }

  reconcile(){
    for(const job of this.scheduler.listSchedules()){
      if(job.enabled&&!this.permitted(job.id)){
        this.scheduler.disable(job.id);
        this.db.prepare('UPDATE proposals SET enabled=0 WHERE id=?').run(job.id);
        this.audit('scheduler','suspend',job.id);
      }
    }
  }

  async runDue(){
    this.reconcile();
    const receipts=await this.scheduler.runDue({maxOccurrences:10});
    for(const receipt of receipts)this.audit('scheduler','run.'+receipt.status,receipt.scheduleId);
    return receipts.length;
  }

  handle(actor,method,path,body={}){
    const member=this.require(actor,[...ROLES]);
    if(method==='GET'&&path==='/identity')return {organization:this.org,role:member.role,fingerprint:actor};
    if(method==='GET'&&path==='/members'){
      this.require(actor,['administrator']);
      return this.db.prepare('SELECT fingerprint,role,expires FROM members ORDER BY fingerprint').all();
    }
    if(method==='POST'&&path==='/members')return this.changeMember(actor,body);
    if(method==='POST'&&path==='/proposals')return this.propose(actor,body);
    if(method==='GET'&&path==='/proposals'){
      this.require(actor,['editor','approver','administrator']);
      return this.db.prepare('SELECT id,owner,reviewer,digest,created,enabled FROM proposals ORDER BY created DESC LIMIT 100').all();
    }
    if(method==='GET'&&/^\/proposals\/job-[a-f0-9-]{36}$/.test(path)){
      this.require(actor,['editor','approver','administrator']);
      const row=this.db.prepare('SELECT * FROM proposals WHERE id=?').get(path.split('/').pop());
      if(!row)deny('NOT_FOUND');
      return {id:row.id,owner:row.owner,digest:row.digest,definition:JSON.parse(row.definition)};
    }
    if(method==='POST'&&path==='/approve')return this.approve(actor,body);
    if(method==='POST'&&path==='/disable'){
      this.require(actor,['approver','administrator']);
      this.atomic(()=>{
        if(!this.db.prepare('UPDATE proposals SET enabled=0 WHERE id=? AND enabled=1').run(body.id).changes)deny('NOT_FOUND');
        this.audit(actor,'disable',body.id);
      });
      this.scheduler.disable(body.id);
      return {id:body.id,enabled:false};
    }
    if(method==='GET'&&path==='/results')return this.scheduler.listResults({limit:3});
    if(method==='GET'&&path==='/audit'){
      this.require(actor,['administrator','approver']);
      return this.db.prepare('SELECT * FROM decisions ORDER BY id DESC LIMIT 200').all();
    }
    deny('NOT_FOUND');
  }

  close(){this.scheduler.close();this.db.close();}
}

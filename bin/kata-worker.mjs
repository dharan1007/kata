#!/usr/bin/env node
import {mkdirSync,readFileSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {SqliteResearchScheduler,inspectWorkerProgram} from '../lib/runtime/sqlite-research-scheduler.js';

function usage(){return `KATA local research worker (Node.js 24.x)

Usage
  node bin/kata-worker.mjs inspect --program PATH
  node bin/kata-worker.mjs schedule --id ID --query QUERY --every 1h [--now] [--program PATH --approve-sha256 HASH] [--source openalex|crossref|both] [--limit 8] [--db PATH]
  node bin/kata-worker.mjs resume --id ID [--db PATH]
  node bin/kata-worker.mjs disable --id ID [--db PATH]
  node bin/kata-worker.mjs list [--db PATH]
  node bin/kata-worker.mjs results [--id ID] [--limit 20] [--db PATH]
  node bin/kata-worker.mjs worker [--once] [--poll-ms 30000] [--db PATH]

The default database is %USERPROFILE%\\.kata\\worker.sqlite (Windows) or ~/.kata/worker.sqlite.
KATA_WORKER_DB or --db can select another local file. The worker is foreground-only and has no network listener.
`;}
function error(code){const result=new Error(code);result.exitCode=2;throw result;}
function parse(argv){
  const [command,...tokens]=argv;
  if(!command||['help','--help','-h'].includes(command))return {command:'help',options:{}};
  const allowed={inspect:new Set(['program']),resume:new Set(['id','db']),schedule:new Set(['id','query','program','approve-sha256','every','now','source','limit','db']),disable:new Set(['id','db']),list:new Set(['db']),results:new Set(['id','limit','db']),worker:new Set(['once','poll-ms','db'])}[command];
  if(!(allowed instanceof Set))error('WORKER_COMMAND_INVALID');
  const options=Object.create(null);
  for(let index=0;index<tokens.length;index++){
    const token=tokens[index];if(!token.startsWith('--'))error('WORKER_ARGUMENT_INVALID');
    const key=token.slice(2);if(!allowed.has(key))error('WORKER_OPTION_INVALID');
    if(Object.hasOwn(options,key))error('WORKER_OPTION_DUPLICATE');
    if(key==='once'||key==='now'){options[key]=true;continue;}
    const value=tokens[++index];if(!value||value.startsWith('--'))error(`WORKER_OPTION_VALUE_REQUIRED:${key}`);
    options[key]=value;
  }
  return {command,options};
}
function interval(value){
  const match=/^(\d+)(ms|s|m|h|d)$/.exec(value??'');if(!match)error('WORKER_INTERVAL_FORMAT_INVALID');
  const unit={ms:1,s:1000,m:60_000,h:3_600_000,d:86_400_000}[match[2]],result=Number(match[1])*unit;
  if(!Number.isSafeInteger(result)||result<60_000||result>365*86_400_000)error('WORKER_INTERVAL_INVALID');
  return result;
}
function dbPath(value){
  const filename=value??process.env.KATA_WORKER_DB??join(homedir(),'.kata','worker.sqlite');
  if(!filename.trim())error('WORKER_DATABASE_REQUIRED');
  const absolute=resolve(filename);mkdirSync(dirname(absolute),{recursive:true,mode:0o700});return absolute;
}
function integer(value,fallback,min,max,code){
  const number=Number(value??fallback);if(!Number.isInteger(number)||number<min||number>max)error(code);return number;
}
function print(value){process.stdout.write(`${JSON.stringify(value,null,2)}\n`);}
const pause=ms=>new Promise(resolvePromise=>setTimeout(resolvePromise,ms));

async function main(){
  const {command,options}=parse(process.argv.slice(2));if(command==='help'){process.stdout.write(usage());return;}
  let program;
  if(options.program!==undefined){
    const file=statSync(options.program);
    if(!file.isFile()||file.size>262144)error('WORKER_PROGRAM_FILE_INVALID');
    try{program=JSON.parse(readFileSync(options.program,'utf8'));}catch{error('WORKER_PROGRAM_FILE_INVALID');}
  }
  if(command==='inspect'){
    if(program===undefined)error('WORKER_PROGRAM_FILE_REQUIRED');
    print(inspectWorkerProgram(program));return;
  }
  if(process.platform!=='win32')process.umask(0o077);
  const scheduler=new SqliteResearchScheduler({filename:dbPath(options.db)});
  try{
    if(command==='schedule'){
      if(!options.id||!options.query||!options.every)error('WORKER_SCHEDULE_ARGUMENTS_REQUIRED');
      const schedule=scheduler.schedule({id:options.id,query:options.query,intervalMs:interval(options.every),source:options.source??'openalex',limit:integer(options.limit,8,1,25,'WORKER_LIMIT_INVALID'),runImmediately:options.now===true,program,approvedSha256:options['approve-sha256']});
      print(schedule);return;
    }
    if(command==='disable'||command==='resume'){if(!options.id)error('WORKER_SCHEDULE_ID_REQUIRED');print(scheduler[command](options.id));return;}
    if(command==='list'){print(scheduler.listSchedules());return;}
    if(command==='results'){
      print(scheduler.listResults({id:options.id,limit:integer(options.limit,20,1,100,'WORKER_RESULTS_LIMIT_INVALID')}));return;
    }
    if(command==='worker'){
      const pollMs=integer(options['poll-ms'],30_000,1_000,3_600_000,'WORKER_POLL_INTERVAL_INVALID');
      do{
        const results=await scheduler.runDue();
        for(const {result,...receipt} of results)print(receipt);
        if(options.once){if(results.some(r=>r.status==='failed'))process.exitCode=1;return;}
        await pause(pollMs);
      }while(true);
    }
  }finally{scheduler.close();}
}

main().catch(error=>{
  const candidate=String(error?.code??error?.message??'WORKER_FAILED');
  const code=/^[A-Z0-9_:-]{1,128}$/.test(candidate)?candidate:'WORKER_FAILED';
  process.stderr.write(`KATA_WORKER_ERROR ${code}\n`);process.exitCode=Number(error?.exitCode)||1;
});

#!/usr/bin/env node
// Optional, read-only Playwright task runner. Sessions are never recycled.
import {readFileSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const roles=new Set(['heading','button','link','textbox','combobox','checkbox','list','navigation','region','status','article','table']);
const reject=code=>{throw new Error(code);};
const allowed=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
const text=value=>typeof value==='string'&&value.trim().length&&value.length<=250;
function read(filename){
  const info=statSync(filename);
  if(!info.isFile()||info.size>65536)reject('TASK_TOO_LARGE');
  const task=JSON.parse(readFileSync(filename,'utf8'));
  if(!allowed(task,['version','url','checks'])||task.version!==1||!Array.isArray(task.checks)||
    task.checks.length<1||task.checks.length>32)reject('INVALID_TASK');
  const url=new URL(task.url);
  if(url.username||url.password||url.search||url.hash||!['https:','http:'].includes(url.protocol)||
    (url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)))reject('INVALID_TASK_ORIGIN');
  for(const check of task.checks){
    if(!allowed(check,['role','name','frame','contains'])||!roles.has(check.role)||!text(check.name)||
      (check.contains!==undefined&&!text(check.contains))||(check.frame!==undefined&&!text(check.frame)))reject('INVALID_TASK_CHECK');
  }
  return {task,url,hash:createHash('sha256').update(JSON.stringify(task)).digest('hex')};
}
async function main(){
  const [mode,file,approval,engine='chromium',...extra]=process.argv.slice(2);
  if(!mode||mode==='--help'){
    console.log('kata-browser inspect TASK.json | kata-browser run TASK.json APPROVED_SHA256 [chromium|firefox|webkit]');
    return;
  }
  const {task,url,hash}=read(file);
  if(mode==='inspect'){console.log(JSON.stringify({task,sha256:hash},null,2));return;}
  if(mode!=='run'||hash!==approval||extra.length||!['chromium','firefox','webkit'].includes(engine))reject('REVIEW_REQUIRED');
  const require=createRequire(join(resolve(process.cwd()),'package.json'));
  let playwright;
  try{playwright=require('playwright');}catch{reject('PLAYWRIGHT_REQUIRED_IN_WORKING_DIRECTORY');}
  const browser=await playwright[engine].launch({headless:true});
  const started=Date.now();
  try{
    const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',permissions:[]});
    const page=await context.newPage();
    let blocked=false;
    context.on('page',popup=>{blocked=true;void popup.close().catch(()=>{});});
    await context.route('**/*',route=>{
      const request=route.request();
      const destination=new URL(request.url());
      if(destination.origin!==url.origin||!['GET','HEAD'].includes(request.method())||
        destination.username||destination.password){
        if(request.isNavigationRequest())blocked=true;
        return route.abort();
      }
      return route.continue();
    });
    await context.routeWebSocket('**/*',socket=>socket.close());
    const response=await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:15000});
    if(!response?.ok()||page.url()!==url.href||blocked)reject('DESTINATION_CHANGED');
    const steps=[];
    for(const [index,check] of task.checks.entries()){
      const remaining=60000-(Date.now()-started);
      if(remaining<=0)reject('DEADLINE_EXCEEDED');
      const timeout=Math.min(remaining,5000);
      let frame=page;
      if(check.frame){
        const candidates=page.frames().filter(f=>f!==page.mainFrame()&&f.name()===check.frame);
        if(candidates.length!==1||new URL(candidates[0].url()).origin!==url.origin)reject('FRAME_CHANGED_STEP_'+(index+1));
        frame=candidates[0];
      }
      const element=frame.getByRole(check.role,{name:check.name,exact:true});
      try{await element.first().waitFor({state:'visible',timeout});}
      catch{reject('MISSING_OR_HIDDEN_STEP_'+(index+1));}
      if(await element.count()!==1)reject('AMBIGUOUS_STEP_'+(index+1));
      if(check.contains!==undefined&&!(await element.innerText({timeout})).includes(check.contains))reject('ASSERTION_FAILED_STEP_'+(index+1));
      if(blocked||page.url()!==url.href||new URL(frame.url()).origin!==url.origin)reject('DESTINATION_CHANGED');
      steps.push({step:index+1,status:'visible',textVerified:check.contains!==undefined});
    }
    console.log(JSON.stringify({engine,version:browser.version(),sha256:hash,durationMs:Date.now()-started,steps}));
  }finally{await browser.close();}
}
main().catch(error=>{
  console.error('KATA_BROWSER_ERROR '+(/^[A-Z0-9_]+$/.test(error.message)?error.message:'EXECUTION_FAILED'));
  process.exitCode=1;
});

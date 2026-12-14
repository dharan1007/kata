import {validateResearchGraph,runLocalResearchGraph} from '../lib/shared/research-graph.js';
import {mountLibrary} from './library.js';

function node(tag,text){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  return el;
}
function button(text,action){
  const el=node('button',text);
  el.type='button';
  el.addEventListener('click',action);
  return el;
}
function label(caption,input){
  const el=node('label',caption+' ');
  el.append(input);
  return el;
}
function field(name){
  const input=node('input');
  input.required=true;
  input.name=name;
  return input;
}
function warn(el,text){
  el.className='callout warn';
  el.setAttribute('role','alert');
  el.textContent=text;
}
function describe(program){
  const actions=node('ol');
  for(const step of program.graph.nodes){
    const fields=Object.entries(step.spec.arguments).map(([k,v])=>k+' = '+(v?.$param?'ask for '+v.$param:v));
    actions.append(node('li',step.spec.target.name.replaceAll('_',' ')+' · '+fields.join(', ')));
  }
  return actions;
}
function exportProgram(program){
  const a=node('a');
  const portable=structuredClone(program);
  delete portable.browserApproved;
  a.href=URL.createObjectURL(new Blob([JSON.stringify(portable,null,2)],{type:'application/json'}));
  a.download=program.name+'.kata.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function workflowImport(panel,ctx){
  const file=node('input'),review=node('div');
  file.type='file';
  file.accept='.json';
  const status=node('p');
  status.setAttribute('role','status');
  file.addEventListener('change',async()=>{
    const selected=file.files[0];
    review.replaceChildren();status.textContent='';
    if(!selected)return;
    try{
      if(selected.size>262144)throw Error();
      const program=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer()));
      if(file.files[0]!==selected)return;
      validateResearchGraph(program);
      const state=ctx.getState();
      if(state.programs.some(p=>p.name===program.name)){
        warn(status,'A workflow already uses that name. Keep the existing version or choose a different file.');return;
      }
      const install=button('Install reviewed workflow',async()=>{
        if(ctx.busy()||ctx.getState()!==state||file.files[0]!==selected||state.programs.some(p=>p.name===program.name)){
          warn(status,'The workspace changed. Review the file again.');return;
        }
        install.disabled=true;
        program.browserApproved=false;
        state.programs.push(program);
        if(await ctx.persist()){ctx.render();await ctx.refresh();}
      });
      review.append(node('h3',program.name),describe(program),node('p','This workflow can edit your local library. Browser clients stay disabled until you allow them in Teach.'),install);
    }catch{warn(status,'Choose a supported KATA research workflow up to 256 KiB. No workflow was installed.');}
  });
  panel.append(node('h3','Import a workflow'),label('Reviewed KATA JSON file',file),review,status);
}

function recordingControls(page,ctx){
  const state=ctx.getState(),slot=state.recording;
  if(!slot)return;
  const target=page.querySelector('.record-banner')??page.querySelector('header');
  if(!target)return;
  const trace=node('div');
  trace.setAttribute('aria-live','polite');
  const pause=button(state.recordingPaused?'Resume recording':'Pause recording',async()=>{
    if(ctx.busy())return;
    state.recordingPaused=!state.recordingPaused;
    await ctx.persist();ctx.render();
  });
  trace.append(node('p',(state.recordingPaused?'Paused · ':'Recording · ')+state.demos[slot].length+' actions'),pause);
  if(state.demos[slot].length){
    const steps=node('ol');
    for(const command of state.demos[slot])steps.append(node('li',command.kind.replaceAll('_',' ')));
    trace.append(steps);
  }
  const note=button('Add private note input',async()=>{
    if(ctx.busy()||state.recordingPaused||state.demos[slot].length>=32)return;
    const last=state.demos[slot].at(-1);
    if(!last){warn(trace,'Save or edit a paper first, then add a note input.');return;}
    state.demos[slot].push({kind:'SET_NOTE',args:{workId:last.args.workId,note:''}});
    await ctx.persist();ctx.render();
  });
  note.disabled=state.recordingPaused||!state.demos[slot].length||state.demos[slot].length>=32;
  trace.append(note);
  target.after(trace);
}

function editRecording(state,slot,ctx){
  const editor=node('details'),list=node('ol'),status=node('p');
  const source=JSON.stringify(state.demos[slot]);
  const history=[structuredClone(state.demos[slot])];
  let index=0;
  const undo=button('Undo',()=>{if(index){index--;draw();}});
  const redo=button('Redo',()=>{if(index<history.length-1){index++;draw();}});
  function change(fn){
    const copy=structuredClone(history[index]);fn(copy);
    history.splice(index+1,history.length,copy);
    if(history.length>64)history.shift();else index++;
    draw();
  }
  function draw(){
    undo.disabled=index===0;redo.disabled=index===history.length-1;
    const commands=history[index];
    list.replaceChildren();
    for(const [i,cmd] of commands.entries()){
      const item=node('li');
      const repeated=i>0&&JSON.stringify(cmd)===JSON.stringify(commands[i-1]);
      item.append(node('span',(repeated?'Repeated action · ':'')+cmd.kind.replaceAll('_',' ')+' · '+cmd.args.workId));
      for(const [label,direction] of [['Move up',-1],['Move down',1]]){
        const control=button(label,()=>change(items=>{items.splice(i+direction,0,...items.splice(i,1));}));
        control.disabled=i+direction<0||i+direction>=commands.length;
        control.setAttribute('aria-label',label+' step '+(i+1));item.append(control);
      }
      const remove=button('Remove step '+(i+1),()=>change(items=>items.splice(i,1)));
      item.append(remove);list.append(item);
    }
  }
  draw();
  const commit=button('Save recording edits',async()=>{
    if(ctx.busy()||ctx.getState()!==state||state.recording||source!==JSON.stringify(state.demos[slot])){
      warn(status,'The recording changed. Reopen this editor.');return;
    }
    const commands=history[index];
    if(commands.length>32){warn(status,'Use 32 actions or fewer.');return;}
    for(const step of commands){
      if(step.kind!=='SAVE_WORK'&&commands.some(c=>c.kind==='SAVE_WORK'&&c.args.workId===step.args.workId)&&
        !commands.slice(0,commands.indexOf(step)).some(c=>c.kind==='SAVE_WORK'&&c.args.workId===step.args.workId)){
        warn(status,'Move Save above the changes to the same paper.');return;
      }
    }
    state.demos[slot]=commands;
    await ctx.persist();ctx.render();
  });
  editor.append(node('summary','Edit recording '+slot),list,undo,redo,commit,status);
  return editor;
}

function runPanel(program,ctx){
  const section=node('article');
  section.className='program';
  section.append(node('h3',program.name),describe(program),
    node('p','This workflow can write to this browser’s library. The exported definition contains fixed IDs, tags and priorities. Review before sharing.'),
    button('Export workflow JSON',()=>exportProgram(program)));
  const form=node('form');
  const review=node('div');
  review.setAttribute('aria-live','polite');
  const ws=ctx.getState().workspace;
  for(const [name,schema] of Object.entries(program.inputSchema.properties)){
    let input;
    if(/^workId\d*$/.test(name)||Array.isArray(schema.enum)){
      input=node('select');
      input.name=name;
      input.required=true;
      input.append(new Option('Select...',''));
      if(schema.enum)for(const v of schema.enum)input.append(new Option(v,v));
      else for(const work of Object.values(ws.knownWorks))input.append(new Option(work.title,work.id));
    }else{
      input=field(name);
      input.required=schema.minLength!==0;
      if(schema.maxLength)input.maxLength=schema.maxLength;
    }
    form.append(label(name,input));
  }
  const preview=node('button','Preview changes');
  preview.type='submit';
  form.append(preview);
  form.addEventListener('input',()=>review.replaceChildren());
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const input=Object.fromEntries(new FormData(form));
    const base=ctx.getState().workspace;
    const prior=JSON.stringify(base),programBytes=JSON.stringify(program),expires=Date.now()+300000;
    let draft=base;
    const list=node('ol');
    try{
      const result=runLocalResearchGraph(program,input,base);
      draft=result.workspace;
      for(const {kind,title,value} of result.changes){
        list.append(node('li',kind.replaceAll('_',' ')+' / '+title+(value===undefined?'':' / '+value)));
      }
    }catch{
      warn(review,'Check the selected paper and inputs. Save a paper before editing it.');
      return;
    }
    const confirm=button('Apply reviewed changes',async()=>{
      if(confirm.disabled||!confirm.isConnected)return;
      const state=ctx.getState();
      if(JSON.stringify(Object.fromEntries(new FormData(form)))!==JSON.stringify(input)||ctx.busy()||Date.now()>expires||programBytes!==JSON.stringify(program)||JSON.stringify(state.workspace)!==prior||!state.programs.includes(program)){
        warn(review,'The workspace changed. Preview the steps again.');
        return;
      }
      confirm.disabled=true;
      const runId=crypto.randomUUID();
      draft.runs[runId]={runId,programId:program.id,status:'success',at:new Date().toISOString(),operations:list.children.length};
      state.workspace=draft;
      state.activity.unshift({at:new Date().toISOString(),source:'human',type:'tool',message:program.name+' applied '+list.children.length+' reviewed actions.'});
      state.activity.length=Math.min(state.activity.length,100);
      const saved=await ctx.persist();
      if(saved===false){warn(review,'Edits are in this tab only. Export the workspace before reloading.');return;}
      ctx.render();
    });
    review.className='';
    review.removeAttribute('role');
    const cancel=button('Cancel preview',()=>{review.replaceChildren();preview.focus();});
    review.replaceChildren(node('p','Destination · this browser’s library. The following changes require write access.'),list,confirm,cancel);
  });
  section.append(form,review);
  return section;
}

function captureExample(demo){
  return demo.map(({kind,args})=>{
    if(!['SAVE_WORK','SET_PRIORITY','ADD_TAG','SET_NOTE'].includes(kind)||typeof args?.workId!=='string')throw Error();
    const values={workId:args.workId};
    if(kind==='ADD_TAG')values.tag=args.tag;
    if(kind==='SET_PRIORITY')values.priority=args.priority;
    // The note is entered by the user at execution time, never inferred from private text.
    if(kind==='SET_NOTE')values.note='';
    return {kind,args:values};
  });
}

function mountTeaching(container,ctx){
  const state=ctx.getState();
  const panel=node('section');
  panel.className='section';
  panel.dataset.studio='teach';
  panel.append(node('h2','Learn from multiple examples'),
    node('p','Record A, save a paper, add a tag and set its priority. Stop, then repeat as B with a different paper. To teach more examples, keep a finished recording before reusing its slot. Compilation sends paper IDs, tags and priorities to this KATA server. Note text stays on this device.'));
  const status=node('div');
  status.setAttribute('aria-live','polite');
  const kept=state.teachingExamples??[];
  const active=['A','B'].filter(k=>state.demos[k].length);
  for(const slot of active){
    const save=button('Keep example '+slot,async()=>{
      try{
        if(ctx.busy()||kept.length>=64||state.demos[slot].length>32)throw Error();
        state.teachingExamples=[...kept,captureExample(state.demos[slot])];
        state.demos[slot]=[];
        await ctx.persist();ctx.render();
      }catch{warn(status,'Check the recording. Up to 64 valid examples can be kept.');}
    });
    save.disabled=Boolean(state.recording);
    panel.append(save);
    if(!state.recording)panel.append(editRecording(state,slot,ctx));
  }
  kept.forEach((demo,i)=>{
    const row=node('p','Example '+(i+1)+' · '+demo.map(s=>s.kind.replaceAll('_',' ')).join(' → ')+' ');
    row.append(button('Remove example '+(i+1),async()=>{
      if(ctx.busy())return;
      state.teachingExamples=kept.filter((_,index)=>index!==i);
      await ctx.persist();ctx.render();
    }));
    panel.append(row);
  });
  const total=kept.length+active.length;
  const form=node('form');
  form.className='compile';
  const input=field('workflowName');
  input.maxLength=128;
  form.append(label('Workflow name',input));
  const submit=node('button','Review '+total+' examples');
  submit.type='submit';
  submit.disabled=Boolean(state.recording)||total<2||total>64;
  form.append(submit);
  panel.append(form,status);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    submit.disabled=true;
    status.className='';
    status.textContent='Checking demonstrations...';
    const requestedName=input.value;
    try{
      const demos=[...kept,...active.map(k=>state.demos[k])].map(captureExample);
      const original=JSON.stringify([state.demos,state.teachingExamples]);
      for(const [index,example] of demos.entries()){
        const length=Math.max(example.length,demos[0].length);
        for(let n=0;n<length;n++){
          if(example[n]?.kind!==demos[0][n]?.kind){
            warn(status,'Example '+(index+1)+', step '+(n+1)+' differs from the first example. Correct this step or use separate workflows.');
            return;
          }
        }
      }
      const response=await fetch('/api/compile',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:input.value,demos,version:2}),signal:AbortSignal.timeout(15000)});
      const result=await response.json();
      if(requestedName!==input.value||ctx.getState()!==state)return;
      if(!response.ok||!result.ok)throw Error();
      if(!result.program){
        warn(status,result.reason==='DUPLICATE_DEMONSTRATION'?'Examples repeat the same values. Record a different paper.':'These examples differ in structure. Compare the order and kind of each action.');
        return;
      }
      const program=result.program;
      validateResearchGraph(program);
      const actions=describe(program);

      const install=button('Install '+program.name,async()=>{
        if(ctx.busy()||ctx.getState()!==state||original!==JSON.stringify([state.demos,state.teachingExamples])||state.recording){
          warn(status,'The recordings changed. Review them again.');return;
        }
        if(state.programs.some(p=>p.name===program.name)){warn(status,'Choose a different workflow name.');return;}
        program.browserApproved=false;
        state.programs.push(program);
        state.teachingExamples=[];
        state.demos={A:[],B:[]};
        if(await ctx.persist()){ctx.render();await ctx.refresh();}
      });
      status.replaceChildren(node('h3','Review '+program.name),actions,
        node('p','Local library writes only. Review fixed values here. Browser clients need a separate approval in Teach.'),install);
    }catch{warn(status,'Could not compile the recordings. Check the name, steps and server connection.');}
    finally{submit.disabled=false;}
  });
  form.addEventListener('input',()=>status.replaceChildren());
  workflowImport(panel,ctx);
  container.append(panel);
}

export function installWorkflowStudio(root,ctx){
  if(typeof MutationObserver==='undefined'||!root?.nodeType)return ()=>{};
  function mount(){
    const page=root.querySelector('.page');
    if(!page||page.querySelector('[data-studio]'))return;
    if(location.pathname==='/research'){mountLibrary(page,ctx);recordingControls(page,ctx);}
    if(location.pathname==='/teach')mountTeaching(page,ctx);
    if(location.pathname==='/tools'||location.pathname==='/teach'){
      const programs=ctx.getState().programs.filter(p=>p?.irVersion===2&&Array.isArray(p.graph?.nodes)&&p.inputSchema?.properties);
      if(!programs.length)return;
      const section=node('section');
      section.className='section';
      section.dataset.studio='replay';
      section.append(node('h2','Run a learned workflow'));
      for(const p of programs){
        try{validateResearchGraph(p);section.append(runPanel(p,ctx));}
        catch{const error=node('p');warn(error,'A saved workflow is incompatible. Record it again before running.');section.append(error);}
      }
      page.append(section);
    }
  }
  const observer=new MutationObserver(mount);
  observer.observe(root,{childList:true});
  mount();
  return ()=>observer.disconnect();
}

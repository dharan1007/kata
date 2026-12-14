function text(value){
  return String(value??'').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/gu,' ').trim();
}
function bib(value){
  const special={'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'};
  return text(value).replace(/[\\{}%&#_$~^]/g,c=>special[c]??'\\'+c);
}
export function bibliography(works){
  if(!works.length||works.some(w=>!text(w.title)))throw Error('MISSING_TITLE');
  return works.map((w,i)=>{
    const title='  title = {{'+bib(w.title)+'}}';
    const fields=[title];
    if(Array.isArray(w.authors)){
      const authors=w.authors.map(a=>bib(typeof a==='string'?a:a?.name??a?.display_name)).filter(Boolean);
      if(authors.length)fields.push('  author = {'+authors.join(' and ')+'}');
    }
    if(/^\d{4}$/.test(w.year))fields.push('  year = {'+w.year+'}');
    const doi=text(w.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'');
    if(/^10\.\d{4,9}\/\S+$/i.test(doi))fields.push('  doi = {'+bib(doi)+'}');
    return '@misc{kata'+(i+1)+',\n'+fields.join(',\n')+'\n}\n';
  }).join('\n');
}

// Accept a bounded RIS subset. Reject incomplete records before any state change.
export function readRis(raw){
  if(typeof raw!=='string'||raw.length>2_000_000)throw Error('FILE_SIZE');
  const entries=[];
  let entry=null;
  for(const line of raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/)){
    if(!line.trim())continue;
    const match=/^([A-Z0-9]{2})  -\s?(.*)$/.exec(line);
    if(!match)throw Error('RIS_LINE');
    const [,key,rawValue]=match;
    const value=text(rawValue);
    if(key==='TY'){
      if(entry||!value||entries.length>=500)throw Error('RIS_RECORD');
      entry={title:'',authors:[],doi:null,year:null};
    }else if(!entry)throw Error('RIS_RECORD');
    else if(key==='ER'){
      if(!entry.title||value)throw Error('RIS_RECORD');
      entries.push(entry);
      entry=null;
    }else if(key==='TI'||key==='T1'){
      if(value.length>2000||(entry.title&&entry.title!==value))throw Error('RIS_TITLE');
      entry.title=value;
    }else if(key==='AU'||key==='A1'){
      if(entry.authors.length>=500||value.length>500)throw Error('RIS_AUTHORS');
      if(value)entry.authors.push(value);
    }else if(key==='PY'||key==='Y1'){
      if(!/^\d{4}(?:\/|$)/.test(value))throw Error('RIS_YEAR');
      entry.year=Number(value.slice(0,4));
    }else if(key==='DO'){
      const doi=value.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase();
      if(!/^10\.\d{4,9}\/\S+$/i.test(doi)||doi.length>512)throw Error('RIS_DOI');
      entry.doi='https://doi.org/'+doi;
    }
  }
  if(entry||!entries.length)throw Error('RIS_RECORD');
  return entries;
}

function el(tag,content){
  const n=document.createElement(tag);
  if(content!==undefined)n.textContent=content;
  return n;
}
function action(label,handler){
  const b=el('button',label);
  b.type='button';
  b.addEventListener('click',handler);
  return b;
}

export function mountLibrary(page,ctx){
  const state=ctx.getState(),form=page.querySelector('form[data-form="search"]');
  if(!form)return;
  const box=el('details');
  box.className='section';
  box.dataset.studio='library';
  box.id='library';
  if(location.hash==='#library'){box.open=true;queueMicrotask(()=>box.scrollIntoView());}
  box.append(el('summary','Library search, imports and saved searches'));
  const status=el('p');
  status.setAttribute('role','status');
  const query=el('input');
  query.type='search';
  query.placeholder='Title, author, DOI or tag';
  query.setAttribute('aria-label','Filter saved papers');
  const list=el('ol'),count=el('p'),order=el('select');
  order.setAttribute('aria-label','Sort saved papers');
  for(const [name,value] of [['Saved order','saved'],['Newest publication','year'],['Most cited','citations'],['Title','title']])order.append(new Option(name,value));
  const collection=collectionControls(state,ctx,box,status,filter);
  const reviewBatch=el('div');
  const works=Object.values(state.workspace.savedWorks);
  const suspected=new Map();
  for(const w of works){
    const title=text(w.title).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
    if(!title)continue;
    const key=JSON.stringify([title,w.year]);
    const group=suspected.get(key)??[];
    group.push(w);suspected.set(key,group);
  }
  const uncertain=[...suspected.values()].filter(rows=>rows.length>1&&rows.some(w=>!w.doi));
  if(uncertain.length){
    const matches=el('details');
    matches.append(el('summary',uncertain.length+' possible duplicates by title and year'));
    for(const group of uncertain.slice(0,50)){
      const items=el('ul');
      items.append(...group.map(w=>el('li',w.title+' / '+(w.doi??w.id)+' / '+(w.authors??[]).join(', '))));
      matches.append(items);
    }
    matches.append(el('p','These papers have not been merged. A title and year alone cannot establish identity.'));
    box.append(matches);
  }
  const tag=el('input');
  tag.setAttribute('aria-label','Tag all matches');tag.placeholder='Tag all matches';tag.maxLength=80;
  let undo=null;
  function previewBatch(){
    const value=tag.value.trim(),folder=destination.value;
    if(!selected.length||(!value&&!folder)){status.textContent='Filter papers and select a collection or enter a tag.';return;}
    const ids=selected.map(w=>w.id),prior=JSON.stringify(state.workspace);
    const targets=el('ol');targets.append(...selected.map(w=>el('li',w.title)));
    const approve=action('Apply to '+ids.length+' papers',async()=>{
      if(ctx.busy()||ctx.getState()!==state||JSON.stringify(state.workspace)!==prior){status.textContent='Workspace changed. Review the selection again.';return;}
      const draft=structuredClone(state.workspace),previous=[];
      for(const id of ids){
        const paper=draft.savedWorks[id];
        previous.push({id,tags:paper.tags,folder:paper.folder??null});
        if(value&&!paper.tags.includes(value)){
          if(paper.tags.length>=32){status.textContent='A selected paper already has 32 tags. No changes saved.';return;}
          paper.tags=[...paper.tags,value];
        }
        if(folder)paper.folder=folder;
      }
      approve.disabled=true;
      state.workspace=draft;
      state.lastBatch=previous.map(row=>({...row,after:draft.savedWorks[row.id].tags,afterFolder:draft.savedWorks[row.id].folder??null}));
      await ctx.persist();ctx.render();
    });
    reviewBatch.replaceChildren(el('p','Add tag '+(value||'(unchanged)')+' / collection '+(folder?state.folders[folder].name:'unchanged')),targets,approve,
      action('Cancel bulk edit',()=>reviewBatch.replaceChildren()));
  }
  if(Array.isArray(state.lastBatch)&&state.lastBatch.length){
    undo=action('Undo last bulk edit',async()=>{
      if(ctx.busy()||ctx.getState()!==state)return;
      const draft=structuredClone(state.workspace);
      for(const row of state.lastBatch){
        const paper=draft.savedWorks[row.id];
        if(!paper||JSON.stringify(paper.tags)!==JSON.stringify(row.after)||(paper.folder??null)!==row.afterFolder){
          status.textContent='A paper changed after the bulk edit. Undo would replace newer work.';return;
        }
        paper.tags=row.tags;
        if(row.folder)paper.folder=row.folder;else delete paper.folder;
      }
      state.workspace=draft;delete state.lastBatch;await ctx.persist();ctx.render();
    });
  }
  const destination=collection.cloneNode(true);
  destination.setAttribute('aria-label','Move matching papers to collection');
  destination.options[0].text='Keep current location';
  destination.addEventListener('change',()=>reviewBatch.replaceChildren());
  tag.addEventListener('input',()=>reviewBatch.replaceChildren());
  order.addEventListener('change',filter);
  let selected=[];
  function filter(){
    const q=query.value.trim().toLowerCase();
    reviewBatch.replaceChildren();
    selected=works.filter(w=>(!collection.value||w.folder===collection.value)&&[w.title,w.doi,w.year,...(w.tags??[]),...(w.authors??[])].join(' ').toLowerCase().includes(q));
    if(order.value!=='saved')selected.sort((a,b)=>(order.value==='title'?a.title.localeCompare(b.title):(b[order.value]??-1)-(a[order.value]??-1))||a.id.localeCompare(b.id));
    count.textContent=selected.length+' of '+works.length+' saved papers'+(selected.length>50?' · showing the first 50':'');
    list.replaceChildren(...selected.slice(0,50).map(w=>el('li',w.title+' · '+(w.tags??[]).join(', '))));
  }
  query.addEventListener('input',filter);
  filter();
  box.append(query,order,count,list,tag,destination,action('Review bulk edit',previewBatch),reviewBatch);
  if(undo)box.append(undo);
  box.append(action('Review removal of matches',()=>{
    if(!selected.length)return;
    const original=JSON.stringify(state.workspace);
    const ids=selected.map(w=>w.id);
    const approved=action('Remove '+ids.length+' saved papers and their notes',async()=>{
      if(ctx.busy()||ctx.getState()!==state||original!==JSON.stringify(state.workspace)){status.textContent='Review the selection again.';return;}
      const draft=structuredClone(state.workspace);
      for(const id of ids)delete draft.savedWorks[id];
      approved.disabled=true;
      state.workspace=draft;delete state.lastBatch;
      await ctx.persist();ctx.render();
    });
    const titles=el('ol');
    titles.append(...selected.map(w=>el('li',w.title)));
    reviewBatch.replaceChildren(el('p','Removes saved copies, notes and tags. Search results, existing backups, activity and workflows stay unchanged.'),titles,approved,action('Keep saved papers',()=>reviewBatch.replaceChildren()));
  }));
  box.append(action('Export matches as BibTeX',()=>{
    try{
      const file=new Blob([bibliography(selected)],{type:'application/x-bibtex;charset=utf-8'});
      const link=el('a');
      link.href=URL.createObjectURL(file);
      link.download='kata-library.bib';
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }catch{status.textContent='Choose at least one paper with a title.';}
  }));
  const upload=el('input'),review=el('div');
  upload.type='file';upload.accept='.ris,.bib,.bibtex';upload.setAttribute('aria-label','Import RIS or BibTeX citations');
  upload.addEventListener('change',async()=>{
    review.replaceChildren();status.textContent='';
    const file=upload.files[0];
    if(!file)return;
    try{
      if(file.size>2_000_000)throw Error();
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const records=raw.trimStart().startsWith('@')?readBibtex(raw):readRis(raw);
      if(upload.files[0]!==file)return;
      const seen=new Set(works.filter(w=>w.doi).map(w=>text(w.doi).toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'')));
      const additions=records.filter(r=>{
        if(!r.doi)return true;
        const key=r.doi.slice('https://doi.org/'.length);
        if(seen.has(key))return false;
        seen.add(key);return true;
      });
      const prior=JSON.stringify(state.workspace);
      review.append(el('p',additions.length+' to add · '+(records.length-additions.length)+' matching DOIs skipped. Papers without a DOI stay separate.'));
      if(!additions.length)return;
      const titles=el('ol');
      titles.append(...additions.map(w=>el('li',w.title)));
      const approve=action('Import reviewed papers',async()=>{
        if(ctx.busy()||ctx.getState()!==state||JSON.stringify(state.workspace)!==prior||upload.files[0]!==file){
          status.textContent='The workspace or file changed. Select the file again.';return;
        }
        approve.disabled=true;
        const next=structuredClone(state.workspace);
        const now=new Date().toISOString();
        for(const record of additions){
          const id=(raw.trimStart().startsWith('@')?'bibtex:':'ris:')+crypto.randomUUID();
          next.knownWorks[id]={...record,id,sources:[{provider:id.split(':')[0],id,observedAt:now}]};
          next.savedWorks[id]={...next.knownWorks[id],tags:[],note:'',priority:'medium',savedAt:now};
        }
        state.workspace=next;
        await ctx.persist();ctx.render();
      });
      review.append(titles,approve);
    }catch{status.textContent='Select a valid UTF-8 RIS or BibTeX file with titles, up to 500 entries and 2 MB. No papers were imported.';}
  });
  box.append(el('h3','Import RIS or BibTeX'),el('p','Only titles, authors, years and DOIs are imported. Review the list before saving.'),upload,review);
  const searches=Array.isArray(state.savedSearches)?state.savedSearches:[];
  box.append(el('h3','Saved searches'),action('Save current search fields',async()=>{
    const entries=[...new FormData(form)].map(([k,v])=>[k,String(v)]);
    if(!form.reportValidity()||!String(new FormData(form).get('query')??'').trim()){
      status.textContent='Enter a search first.';return;
    }
    if(ctx.busy()||searches.length>=64||entries.length>64||entries.some(([k,v])=>k.length>64||v.length>500)){
      status.textContent='Finish other edits first. Keep up to 64 searches with 64 fields of up to 500 characters each.';return;
    }
    if(searches.some(s=>JSON.stringify(s)===JSON.stringify(entries))){
      status.textContent='This search is already saved.';return;
    }
    state.savedSearches=[...searches,entries];
    await ctx.persist();ctx.render();
  }));
  for(const [i,entries] of searches.entries()){
    if(!Array.isArray(entries)||!entries.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(s=>typeof s==='string')))continue;
    const values=new URLSearchParams(entries);
    const row=el('p');
    row.append(action('Load '+values.get('query')+' · '+values.get('source'),()=>{
      for(const field of form.elements){
        if(!field.name)continue;
        if(field.type==='checkbox')field.checked=values.has(field.name);
        else if(field.multiple)for(const opt of field.options)opt.selected=values.getAll(field.name).includes(opt.value);
        else field.value=values.get(field.name)??'';
      }
      form.querySelector('[name="query"]').focus();
      status.textContent='Search fields loaded. Select Search to contact the providers.';
    }),action('Remove search '+(i+1),async()=>{
      if(ctx.busy())return;
      state.savedSearches=searches.filter((_,j)=>i!==j);
      await ctx.persist();ctx.render();
    }));
    box.append(row);
  }
  box.append(status);
  form.after(box);
}

function collectionControls(state,ctx,box,status,filter){
  const folders=state.folders??{};
  const picker=el('select');
  picker.setAttribute('aria-label','Filter by collection');
  picker.append(new Option('All collections',''));
  for(const [id,item] of Object.entries(folders)){
    const path=[],seen=new Set();
    let current=id;
    while(current&&Object.hasOwn(folders,current)&&!seen.has(current)){
      seen.add(current);path.unshift(folders[current].name);current=folders[current].parent;
    }
    picker.append(new Option(path.join(' / '),id));
  }
  picker.addEventListener('change',filter);
  const name=el('input');
  name.placeholder='New collection name';name.maxLength=80;
  name.setAttribute('aria-label',name.placeholder);
  const parent=picker.cloneNode(true);
  parent.options[0].text='Top level';
  parent.setAttribute('aria-label','Parent collection');
  async function update(move){
    if(ctx.busy()||ctx.getState()!==state)return;
    const id=move?picker.value:crypto.randomUUID();
    const title=move?folders[id]?.name:name.value.trim();
    if(!id||!title||(!move&&Object.keys(folders).length>=200)){
      status.textContent='Select an existing collection to move, or name a new one. Up to 200 are supported.';return;
    }
    let cur=parent.value;
    const seen=new Set([id]);
    while(cur){
      if(seen.has(cur)||!Object.hasOwn(folders,cur)){status.textContent='Choose a parent outside this collection.';return;}
      seen.add(cur);cur=folders[cur].parent;
    }
    state.folders={...folders,[id]:{name:title,parent:parent.value}};
    await ctx.persist();ctx.render();
  }
  box.append(picker,name,parent,action('Create collection',()=>update(false)),action('Move collection',()=>update(true)));
  return picker;
}

// A deliberately small BibTeX grammar. Reject macros, TeX commands we cannot
// round-trip and malformed records instead of guessing their visible text.
export function readBibtex(raw){
  if(typeof raw!=='string'||raw.length>2_000_000)throw Error('FILE_SIZE');
  const records=[],keys=new Set();
  let i=0;
  const invalid=()=>{throw Error('BIBTEX_RECORD');};
  function space(){while(i<raw.length&&/\s/.test(raw[i]))i++;}
  function expect(c){space();if(raw[i++]!==c)invalid();}
  function token(){
    space();const start=i;
    while(i<raw.length&&/[A-Za-z0-9:_.+-]/.test(raw[i]))i++;
    if(i===start||i-start>256)invalid();
    return raw.slice(start,i);
  }
  function value(){
    space();
    if(/[0-9]/.test(raw[i]))return token();
    const open=raw[i++];
    if(open!=='{'&&open!=='"')invalid();
    let depth=0,out='';
    while(i<raw.length){
      const c=raw[i++];
      if(c==='\\'){
        if(/[\\{}%&#_$~^"]/.test(raw[i]))out+=raw[i++];
        else{
          const command=token();
          const special={textbackslash:'\\',textasciitilde:'~',textasciicircum:'^'};
          if(!Object.hasOwn(special,command))invalid();
          expect('{');expect('}');out+=special[command];
        }
      }else if(c==='{'){if(++depth>32)invalid();}
      else if(c==='}'&&depth>0)depth--;
      else if(!depth&&((open==='{'&&c==='}')||(open==='"'&&c==='"')))return text(out);
      else out+=c;
      if(out.length>64000)invalid();
    }
    invalid();
  }
  space();
  while(i<raw.length){
    if(records.length>=500)invalid();
    expect('@');
    const kind=token().toLowerCase();
    if(['comment','string','preamble'].includes(kind))invalid();
    expect('{');const key=token();expect(',');
    if(keys.has(key))invalid();keys.add(key);
    const fields=Object.create(null);
    space();
    while(i<raw.length&&raw[i]!=='}'){
      const name=token().toLowerCase();expect('=');
      if(Object.hasOwn(fields,name))invalid();
      fields[name]=value();space();
      if(raw[i]==='}')break;
      expect(',');space();
    }
    expect('}');space();
    const title=fields.title,authors=(fields.author??'').split(/\s+and\s+/i).map(text).filter(Boolean);
    if(!title||title.length>2000||authors.length>500||authors.some(a=>a.length>500))invalid();
    const doi=(fields.doi??'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase();
    if(doi&&(!/^10\.\d{4,9}\/\S+$/.test(doi)||doi.length>512))invalid();
    if(fields.year&&!/^\d{4}$/.test(fields.year))invalid();
    records.push({title,authors,year:fields.year?Number(fields.year):null,doi:doi?'https://doi.org/'+doi:null});
  }
  if(!records.length)invalid();
  return records;
}

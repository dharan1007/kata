import {applyCommand} from './workspace-commands.js';
import {assertSchema} from './schema.js';

const fields=new Map([['SAVE_WORK',null],['SET_PRIORITY','priority'],['ADD_TAG','tag'],['SET_NOTE','note']]);
export const scope='workspace:write';
export function reject(){throw new Error('INVALID_PROGRAM');}
export function validateValue(field,value){
  if(typeof value!=='string')reject();
  if(field==='priority'&&!['low','medium','high'].includes(value))reject();
  if(field==='tag'&&(!value.trim()||value.length>80))reject();
  if(field==='note'&&value.length>4000)reject();
  if(field==='workId'&&(!value.trim()||value.length>128))reject();
}
export function keysFor(kind,args){
  if(!fields.has(kind)||!args||typeof args!=='object'||Array.isArray(args))reject();
  const keys=['workId',fields.get(kind)].filter(Boolean);
  if(Object.keys(args).length!==keys.length||keys.some(k=>!Object.hasOwn(args,k)))reject();
  return keys;
}

// Resolve only the effect-limited research subset, including programs imported from a backup.
export function validateResearchGraph(program,input){
  if(program?.irVersion!==2||typeof program.name!=='string'||!/^[a-z0-9_.-]{1,128}$/.test(program.name)||program.name.startsWith('kata_'))reject();
  const schema=program.inputSchema;
  if(schema?.type!=='object'||!schema.properties||Array.isArray(schema.properties)||!Array.isArray(schema.required)||schema.additionalProperties!==false)reject();
  const declared=Object.keys(schema.properties),used=new Set(),ids=new Set();
  if(declared.length>64||schema.required.length!==declared.length||new Set(schema.required).size!==declared.length||
    schema.required.some(k=>!Object.hasOwn(schema.properties,k)))reject();
  if(Object.keys(schema).some(k=>!['type','properties','required','additionalProperties'].includes(k)))reject();
  if(program.policies?.failClosed!==true||program.outputSchema!==true||typeof program.description!=='string')reject();
  const graph=program?.graph;
  if(!Array.isArray(graph?.nodes)||graph.nodes.length>32||!graph.nodes.length||
    !Array.isArray(graph.edges)||graph.edges.length!==graph.nodes.length-1||
    !Array.isArray(graph.entry)||graph.entry.length!==1||graph.entry[0]!==graph.nodes[0]?.id)reject();
  const steps=graph.nodes.map((node,index)=>{
    if(typeof node?.id!=='string'||!node.id||ids.has(node.id))reject();
    ids.add(node.id);
    const target=node?.spec?.target;
    if(node?.kind!=='invoke'||target?.transport!=='semantic'||node.effect?.class!=='REVERSIBLE_WRITE'||
      node.effect.idempotency!=='intrinsic'||node.retry?.maxAttempts!==1||
      node.capabilities?.length!==1||node.capabilities[0]!==scope||
      node.authorization?.scopes?.length!==1||node.authorization.scopes[0]!==scope||
      Object.keys(node.authorization).length!==1||node.outputSchema!==true)reject();
    if(index){
      const edge=graph.edges[index-1];
      if(edge?.from!==graph.nodes[index-1].id||edge.to!==node.id||Object.keys(edge).length!==2)reject();
    }
    const args=node.spec.arguments;
    for(const key of keysFor(target.name,args)){
      const v=args[key];
      if(typeof v==='string'&&key!=='note'){validateValue(key,v);continue;}
      if(!v||typeof v.$param!=='string'||Object.keys(v).length!==1||
        (input!==undefined&&!Object.hasOwn(input,v.$param))||!Object.hasOwn(program.inputSchema?.properties??{},v.$param))reject();
      if(!new RegExp('^'+key+'(?:[2-9]|[1-9][0-9])?$').test(v.$param))reject();
      const field=schema.properties[v.$param];
      if(field?.type!=='string'||Object.keys(field).some(k=>!['type','minLength','maxLength','enum'].includes(k)))reject();
      if(key==='priority'){
        if(!Array.isArray(field.enum)||field.enum.length!==3||field.enum.some((v,i)=>v!==['low','medium','high'][i]))reject();
      }else if(field.minLength!==(key==='note'?0:1)||field.maxLength!==(key==='workId'?128:key==='tag'?80:4000)||field.enum!==undefined)reject();
      used.add(v.$param);
      if(input!==undefined)validateValue(key,input[v.$param]);
    }
    return {kind:target.name,args};
  });
  if(used.size!==declared.length)reject();
  if(program.description!==steps.map(s=>s.kind).join(' \u2192 '))reject();
  if(input!==undefined)assertSchema(schema,input);
  return steps;
}

export function runLocalResearchGraph(program,input,workspace){
  const steps=validateResearchGraph(program,input);
  let draft=workspace;
  const changes=[];
  for(const step of steps){
    const args=Object.fromEntries(Object.entries(step.args).map(([key,v])=>[key,v?.$param?input[v.$param]:v]));
    draft=applyCommand(draft,{kind:step.kind,args});
    const paper=draft.savedWorks[args.workId];
    if(!paper||(step.kind==='SET_PRIORITY'&&paper.priority!==args.priority)||
      (step.kind==='SET_NOTE'&&paper.note!==args.note)||(step.kind==='ADD_TAG'&&!paper.tags.includes(args.tag.trim())))reject();
    changes.push({kind:step.kind,title:paper.title,value:args.tag??args.priority??args.note});
  }
  return {workspace:draft,changes,completed:changes.length};
}

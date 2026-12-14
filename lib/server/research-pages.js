import {createHash} from 'node:crypto';
import {queryDoi} from './doi.js';
import {searchOpenAlex} from './openalex.js';
import {searchCrossref} from './crossref.js';
import {researchFilters} from '../shared/research-filters.js';

function invalid(){throw new Error('INVALID_ARGUMENTS');}
const idPatterns={author:/^A[1-9]\d{0,18}$/,institution:/^I[1-9]\d{0,18}$/,venue:/^S[1-9]\d{0,18}$/};
export async function searchPage(query,limit,source,options,request){
  if(!['openalex','crossref'].includes(source)||queryDoi(query)||!Number.isSafeInteger(limit)||limit<1||limit>25)invalid();
  const filters=researchFilters(source,options);
  const facet={};
  for(const [key,pattern] of Object.entries(idPatterns)){
    const value=request[key];
    if(!value)continue;
    if(source!=='openalex'||!pattern.test(value))invalid();
    facet[key]=value;
  }
  if(request.access){
    if(source!=='openalex'||!['open','closed'].includes(request.access))invalid();
    facet.access=request.access;
  }
  const identity=createHash('sha256').update(JSON.stringify([String(query).trim(),source,limit,filters,facet])).digest('hex');
  let cursor=source==='openalex'?1:'*';
  if(request.next){
    if(request.next.length>12000)invalid();
    let continuation;
    try{continuation=JSON.parse(Buffer.from(request.next,'base64url').toString('utf8'));}catch{invalid();}
    if(continuation?.identity!==identity)invalid();
    cursor=continuation.cursor;
    if(source==='openalex'){
      if(!Number.isSafeInteger(cursor)||cursor<2||cursor*limit>10000)invalid();
    }else if(typeof cursor!=='string'||!cursor||cursor.length>8000||/[\x00-\x1f\x7f]/.test(cursor))invalid();
  }
  const pageOptions={...options,paging:{cursor,facet}};
  const result=source==='openalex'?await searchOpenAlex(query,limit,pageOptions):await searchCrossref(query,limit,pageOptions);
  const {nextCursor,...meta}=result.meta;
  const next=nextCursor==null?null:Buffer.from(JSON.stringify({identity,cursor:nextCursor})).toString('base64url');
  return {works:result.works,meta:{...meta,paging:{identity,next,facet,atLimit:source==='openalex'&&(cursor+1)*limit>10000&&result.works.length===limit}}};
}

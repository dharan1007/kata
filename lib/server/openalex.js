import {discardProviderBody,readProviderJson} from './provider-response.js';

import {openAlexDoiUrl,queryDoi} from './doi.js';
import {normalizeOpenAlexWorkTypes} from '../shared/openalex-work-types.js';
import {normalizePublicationYearRange} from '../shared/research-filters.js';
export {normalizePublicationYearRange};
export function buildOpenAlexUrl(query,limit=8,yearRange=null,workTypes=null){
  const q=String(query??'').trim(); if(!q||q.length>240)throw new Error('INVALID_QUERY'); const n=Math.max(1,Math.min(25,Number.parseInt(limit,10)||8));
  const url=new URL('https://api.openalex.org/works'); const doi=queryDoi(q); const range=normalizePublicationYearRange(yearRange); const selectedTypes=normalizeOpenAlexWorkTypes(workTypes); const filters=[];
  if(doi)filters.push(`doi:${doi}`);else url.searchParams.set('search',q);
  if(range)filters.push(`publication_year:${range.from}-${range.to}`);
  if(selectedTypes.length)filters.push('type:'+selectedTypes.join('|'));
  if(filters.length)url.searchParams.set('filter',filters.join(','));
  url.searchParams.set('per-page',String(n)); url.searchParams.set('select','id,title,type,publication_year,cited_by_count,authorships,is_authors_truncated,doi,primary_location,updated_date'); return url;
}
function workId(id){return String(id??'').split('/').filter(Boolean).at(-1)??'';}
function optionalList(value){
  if(value==null)return [];
  if(!Array.isArray(value))throw new Error('UPSTREAM_INVALID_RESPONSE');
  return value;
}
const textOrNull=value=>typeof value==='string'&&value.length?value:null;
function mapAuthorship(row){
  if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('UPSTREAM_INVALID_RESPONSE');
  const institutions=new Map();
  for(const institution of optionalList(row.institutions)){
    const id=textOrNull(institution?.id);
    if(id)institutions.set(id,{id,ror:textOrNull(institution.ror)});
  }
  for(const affiliation of optionalList(row.affiliations)){
    for(const id of optionalList(affiliation?.institution_ids)){
      if(textOrNull(id)&&!institutions.has(id))institutions.set(id,{id,ror:null});
    }
  }
  return {authorId:textOrNull(row.author?.id),name:textOrNull(row.author?.display_name)??textOrNull(row.raw_author_name),institutions:[...institutions.values()]};
}
function mapWork(w,observedAt){
  const doi=openAlexDoiUrl(w.doi),landing=w.primary_location?.landing_page_url;
  const openAlexAuthorships=w.authorships.map(mapAuthorship);
  const openAlexId=String(w.id??'');
  const sources=[{provider:'openalex',id:openAlexId,observedAt,updatedAt:textOrNull(w.updated_date)}];
  return{id:workId(w.id),openAlexId,sources,title:String(w.title??'Untitled'),workType:textOrNull(w.type),year:Number.isInteger(w.publication_year)?w.publication_year:null,citations:Number.isFinite(w.cited_by_count)?w.cited_by_count:0,authors:openAlexAuthorships.map(row=>row.name).filter(Boolean),openAlexAuthorships,openAlexAuthorsTruncated:typeof w.is_authors_truncated==='boolean'?w.is_authors_truncated:null,doi,url:(landing===w.doi?doi:landing)??doi??w.id??null};}
function numericHeader(headers,name){const raw=headers?.get?.(name);if(raw==null||raw==='')return null;const value=Number(raw);return Number.isFinite(value)?value:null;}
function rateLimitMeta(headers){
  const rateLimit={limit:numericHeader(headers,'x-ratelimit-limit'),remaining:numericHeader(headers,'x-ratelimit-remaining'),creditsUsed:numericHeader(headers,'x-ratelimit-credits-used'),resetSeconds:numericHeader(headers,'x-ratelimit-reset')};
  return Object.values(rateLimit).some(value=>value!=null)?rateLimit:null;
}
function parseHttpDate(value){
  const raw=String(value??'').trim();
  const imf=/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
  const rfc850=/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
  const asctime=/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) {1,2}\d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/;
  if(!imf.test(raw)&&!rfc850.test(raw)&&!asctime.test(raw))return null;
  const timestamp=Date.parse(raw);
  return Number.isFinite(timestamp)?Math.max(0,Math.ceil((timestamp-Date.now())/1000)):null;
}
function retryAfterSeconds(headers){
  const raw=headers?.get?.('retry-after');
  if(typeof raw==='string'&&raw.trim()){
    const value=raw.trim();
    if(/^\d+$/.test(value)){const parsed=Number(value);if(Number.isSafeInteger(parsed))return parsed;}
    else {const parsed=parseHttpDate(value);if(parsed!=null)return parsed;}
  }
  const reset=numericHeader(headers,'x-ratelimit-reset');
  return reset!=null&&reset<=Number.MAX_SAFE_INTEGER?Math.ceil(Math.max(0,reset)):null;
}
function rateLimitError(headers){
  const error=new Error('UPSTREAM_RATE_LIMITED');
  const rawReset=numericHeader(headers,'x-ratelimit-reset');
  const reset=rawReset!=null&&rawReset<=Number.MAX_SAFE_INTEGER?Math.ceil(Math.max(0,rawReset)):null;
  const retry=retryAfterSeconds(headers)??reset;
  if(retry!=null)error.details={retryAfterSeconds:retry,...(reset!=null&&retry!==reset?{rateLimitResetSeconds:reset}:{})};
  return error;
}
const cancelledError=()=>new Error('REQUEST_CANCELLED');
const sleep=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(cancelledError());return;}
  let settled=false;
  const cleanup=()=>signal?.removeEventListener?.('abort',onAbort);
  const finish=()=>{if(settled)return;settled=true;cleanup();resolve();};
  const onAbort=()=>{if(settled)return;settled=true;clearTimeout(timer);cleanup();reject(cancelledError());};
  const timer=setTimeout(finish,ms);
  signal?.addEventListener?.('abort',onAbort,{once:true});
});
export async function searchOpenAlex(query,limit=8,options={}){
  const yearRange=normalizePublicationYearRange(options.yearRange); const workTypes=normalizeOpenAlexWorkTypes(options.workTypes); const fetchImpl=options.fetchImpl??fetch, sleepImpl=options.sleepImpl??sleep, retries=options.retries??2, retryDelayMs=options.retryDelayMs??150, timeoutMs=options.timeoutMs??8000, url=buildOpenAlexUrl(query,limit,yearRange,workTypes);
  const paging=options.paging;
  if(paging){
    const {cursor,facet}=paging;
    url.searchParams.set('page',String(cursor));
    const filters=[url.searchParams.get('filter')].filter(Boolean);
    if(facet.author)filters.push('authorships.author.id:'+facet.author);
    if(facet.institution)filters.push('authorships.institutions.id:'+facet.institution);
    if(facet.venue)filters.push('primary_location.source.id:'+facet.venue);
    if(facet.access)filters.push('is_oa:'+String(facet.access==='open'));
    if(filters.length)url.searchParams.set('filter',filters.join(','));
    url.searchParams.set('select',url.searchParams.get('select')+',open_access');
  }
  const headers={Accept:'application/json','User-Agent':'KATA-WebMCP/3.0'};
  const retryDelay=attempt=>retryDelayMs*(2**attempt);
  for(let attempt=0;;attempt++){
    const timeoutSignal=AbortSignal.timeout(timeoutMs);
    const signal=options.signal?AbortSignal.any([options.signal,timeoutSignal]):timeoutSignal;
    let res;
    try{res=await fetchImpl(url,{signal,headers});}catch(error){if(options.signal?.aborted)throw cancelledError(); if(timeoutSignal.aborted)throw new Error('UPSTREAM_TIMEOUT'); if(attempt<retries){await sleepImpl(retryDelay(attempt),options.signal);continue;} throw new Error('UPSTREAM_UNAVAILABLE');}
    if(!res.ok){
      await discardProviderBody(res);
      if(options.signal?.aborted)throw cancelledError();
      if(timeoutSignal.aborted)throw new Error('UPSTREAM_TIMEOUT');
      if(res.status>=500&&attempt<retries){await sleepImpl(retryDelay(attempt),options.signal);continue;}
      if(res.status===429)throw rateLimitError(res.headers);
      throw new Error('UPSTREAM_UNAVAILABLE');
    }
    const data=await readProviderJson(res,signal,timeoutSignal,options.signal); if(!data||!Array.isArray(data.results)||data.results.some(work=>!work||typeof work!=='object'||!Array.isArray(work.authorships)))throw new Error('UPSTREAM_INVALID_RESPONSE');
    const rateLimit=rateLimitMeta(res.headers);
    const observedAt=new Date().toISOString();
    const filters={...(yearRange?{publicationYear:yearRange}:{}),...(workTypes.length?{workTypes}:{})};
    const works=data.results.map(row=>{
      const item=mapWork(row,observedAt);
      if(paging){
        item.venue=row.primary_location?.source?.display_name??null;
        item.venueId=row.primary_location?.source?.id??null;
        item.access=typeof row.open_access?.is_oa==='boolean'?(row.open_access.is_oa?'open':'closed'):'unknown';
      }
      return item;
    }).filter(w=>w.id);
    const nextCursor=paging&&data.results.length===limit&&
      (paging.cursor+1)*limit<=10000&&(!Number.isFinite(data.meta?.count)||paging.cursor*limit<data.meta.count)?paging.cursor+1:null;
    return{works,meta:{source:'openalex',query:String(query).trim(),count:data.results.length,...(paging?{nextCursor}:{}),...(Object.keys(filters).length?{filters}:{}),...(rateLimit?{rateLimit}:{})}};
  }
}

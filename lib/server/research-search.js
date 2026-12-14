import {searchOpenAlex} from './openalex.js';
import {researchFilters} from '../shared/research-filters.js';
import {searchCrossref} from './crossref.js';
import {doiPath,queryDoi} from './doi.js';

const PROVIDER_NAMES=['openalex','crossref'];
const FAILURE_CODES=new Set(['UPSTREAM_RATE_LIMITED','UPSTREAM_TIMEOUT','UPSTREAM_UNAVAILABLE','UPSTREAM_INVALID_RESPONSE','UPSTREAM_RESPONSE_TOO_LARGE']);

function recordSource(provider,work){
  const id=provider==='openalex'?(work.openAlexId??work.id):(work.crossrefId??work.id);
  return work.sources?.find(source=>source.provider===provider&&source.id===id)??{provider,id:String(id??'')};
}

export function mergeResearchWorks(openalexWorks,crossrefWorks){
  const groups=new Map();
  for(const [provider,works] of [['openalex',openalexWorks],['crossref',crossrefWorks]]){
    for(const work of works){
      const doi=queryDoi(work.doi),source=recordSource(provider,work);
      const key=doi?`doi:${doi}`:`${provider}:${source.id}`;
      const existing=groups.get(key);
      if(!existing){
        groups.set(key,{...work,doi:doi?`https://doi.org/${doiPath(doi)}`:work.doi,sources:[source]});
        continue;
      }
      if(!existing.sources.some(item=>item.provider===source.provider&&item.id===source.id))existing.sources.push(source);
      for(const field of ['openAlexId','crossrefId'])if(!existing[field]&&work[field])existing[field]=work[field];
      if((!existing.title||existing.title==='Untitled')&&work.title)existing.title=work.title;
      if(existing.year==null&&work.year!=null)existing.year=work.year;
      if((!Array.isArray(existing.authors)||!existing.authors.length)&&work.authors?.length)existing.authors=work.authors;
      if(!existing.url&&work.url)existing.url=work.url;
    }
  }
  return[...groups.values()];
}

function providerStatus(result,error){
  if(result){
    return{status:'available',count:result.works.length,...(Number.isFinite(result.meta?.total)?{total:result.meta.total}:{}),...(result.meta?.rateLimit?{rateLimit:result.meta.rateLimit}:{})};
  }
  const code=FAILURE_CODES.has(error?.message)?error.message:'UPSTREAM_UNAVAILABLE';
  const details=code==='UPSTREAM_RATE_LIMITED'&&Number.isSafeInteger(error?.details?.retryAfterSeconds)&&error.details.retryAfterSeconds>=0
    ?{retryAfterSeconds:error.details.retryAfterSeconds,...(Number.isSafeInteger(error.details.rateLimitResetSeconds)&&error.details.rateLimitResetSeconds>=0?{rateLimitResetSeconds:error.details.rateLimitResetSeconds}:{})}
    :undefined;
  return{status:'unavailable',code,...(details?{details}:{})};
}

export function createResearchSearch({openAlex=searchOpenAlex,crossref=searchCrossref}={}){
  return async function searchResearch(query,limit=8,source='openalex',options={}){
    const filters=researchFilters(source,options);
    if(source==='openalex')return openAlex(query,limit,{...options,...filters});
    if(source==='crossref')return crossref(query,limit,options);
    const settled=await Promise.allSettled([
      openAlex(query,limit,options),
      crossref(query,limit,options)
    ]);
    if(options.signal?.aborted||settled.some(result=>result.status==='rejected'&&result.reason?.message==='REQUEST_CANCELLED'))throw new Error('REQUEST_CANCELLED');
    const results=Object.fromEntries(PROVIDER_NAMES.map((name,index)=>[name,settled[index].status==='fulfilled'?settled[index].value:null]));
    const errors=Object.fromEntries(PROVIDER_NAMES.map((name,index)=>[name,settled[index].status==='rejected'?settled[index].reason:null]));
    const providers=Object.fromEntries(PROVIDER_NAMES.map(name=>[name,providerStatus(results[name],errors[name])]));
    const available=PROVIDER_NAMES.filter(name=>results[name]);
    if(!available.length){const error=new Error('UPSTREAM_UNAVAILABLE');error.details={providers};throw error;}
    const works=mergeResearchWorks(results.openalex?.works??[],results.crossref?.works??[]);
    return{works,meta:{source:'both',query:String(query).trim(),count:works.length,partial:available.length!==PROVIDER_NAMES.length,providers,mergePolicy:'normalized DOI identity; OpenAlex fields preferred, Crossref fills missing fields'}};
  };
}

export const searchResearch=createResearchSearch();

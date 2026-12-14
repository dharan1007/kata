import {discardProviderBody,readProviderJson} from './provider-response.js';
import {doiName,doiPath,queryDoi} from './doi.js';

const cancelledError=()=>new Error('REQUEST_CANCELLED');

export function buildCrossrefUrl(query,limit=8,mailto){
  const q=String(query??'').trim();
  if(!q||q.length>240)throw new Error('INVALID_QUERY');
  const doi=queryDoi(q);
  const rows=Math.max(1,Math.min(25,Number.parseInt(limit,10)||8));
  const url=new URL(doi?`https://api.crossref.org/v1/works/${doiPath(doi)}`:'https://api.crossref.org/v1/works');
  if(!doi){
    url.searchParams.set('query.bibliographic',q);
    url.searchParams.set('rows',String(rows));
    url.searchParams.set('select','DOI,title,author,published,issued,is-referenced-by-count,URL,indexed,deposited');
  }
  if(typeof mailto==='string'&&mailto.trim())url.searchParams.set('mailto',mailto.trim());
  return url;
}

function dateYear(value){
  const parts=value?.['date-parts']?.[0];
  return Array.isArray(parts)&&Number.isInteger(parts[0])?parts[0]:null;
}

function mapWork(item,observedAt){
  const raw=String(item.DOI??'').trim();
  const doi=doiName(raw)??raw.toLowerCase();
  const id=doi?`crossref:${doi}`:null;
  if(!id)return null;
  const resolver='https://doi.org/'+(doi.isWellFormed()?doiPath(doi):doi);
  const title=Array.isArray(item.title)?item.title[0]:item.title;
  const date=dateYear(item.published)||dateYear(item.issued);
  const textOrNull=value=>typeof value==='string'&&value.length?value:null;
  const sources=[{provider:'crossref',id:doi,observedAt,indexedAt:textOrNull(item.indexed?.['date-time']),depositedAt:textOrNull(item.deposited?.['date-time']),indexVersion:textOrNull(item.indexed?.version)}];
  return{
    id,crossrefId:doi,sources,title:String(title??'Untitled'),year:date,
    citations:Number.isFinite(item['is-referenced-by-count'])?item['is-referenced-by-count']:0,
    authors:(item.author??[]).map(author=>[author.given,author.family].filter(value=>typeof value==='string'&&value).join(' ')||(typeof author.name==='string'?author.name:'')).filter(Boolean),
    doi:resolver,url:/^https?:\/\/(?:dx\.)?doi\.org\//i.test(item.URL??'')?resolver:item.URL??resolver
  };
}

export async function searchCrossref(query,limit=8,options={}){
  const doi=queryDoi(query);
  const url=buildCrossrefUrl(query,limit,options.mailto);
  if(options.paging)url.searchParams.set('cursor',options.paging.cursor);
  const timeoutMs=options.timeoutMs??8000;
  const timeoutSignal=AbortSignal.timeout(timeoutMs);
  const signal=options.signal?AbortSignal.any([options.signal,timeoutSignal]):timeoutSignal;
  let response;
  try{response=await (options.fetchImpl??fetch)(url,{signal,headers:{Accept:'application/json','User-Agent':'KATA-WebMCP/3.0'}});}
  catch(error){if(options.signal?.aborted)throw cancelledError();if(timeoutSignal.aborted)throw new Error('UPSTREAM_TIMEOUT');throw new Error('UPSTREAM_UNAVAILABLE');}
  if(!response.ok){
    await discardProviderBody(response);
    if(options.signal?.aborted)throw cancelledError();
    if(timeoutSignal.aborted)throw new Error('UPSTREAM_TIMEOUT');
    if(response.status===429){
      const error=new Error('UPSTREAM_RATE_LIMITED');
      const value=response.headers?.get?.('retry-after');
      if(value&&/^[0-9]{1,7}$/.test(value))error.details={retryAfterSeconds:Number(value)};
      throw error;
    }
    if(doi&&response.status===404)return{works:[],meta:{source:'crossref',query:String(query).trim(),count:0,total:0}};
    throw new Error('UPSTREAM_UNAVAILABLE');
  }
  const data=await readProviderJson(response,signal,timeoutSignal,options.signal);
  const items=doi?[data?.message]:data?.message?.items,total=doi?1:data?.message?.['total-results'];
  if(!Array.isArray(items)||!Number.isFinite(total))throw new Error('UPSTREAM_INVALID_RESPONSE');
  if(items.some(item=>!item||typeof item!=='object'||!Array.isArray(item.author)&&item.author!=null||(item.author??[]).some(author=>!author||typeof author!=='object'||Array.isArray(author))))throw new Error('UPSTREAM_INVALID_RESPONSE');
  const observedAt=new Date().toISOString();
  const next=data.message?.['next-cursor'];
  const nextCursor=items.length===limit&&typeof next==='string'&&next.length>0&&next.length<=8000?next:null;
  return{works:items.map(row=>mapWork(row,observedAt)).filter(Boolean),meta:{source:'crossref',query:String(query).trim(),count:items.length,total,...(options.paging?{nextCursor}:{})}};
}

import {normalizeOpenAlexWorkTypes} from './openalex-work-types.js';

export function normalizePublicationYearRange(value){
  if(value==null)return null;
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==2||
    !Object.hasOwn(value,'from')||!Object.hasOwn(value,'to')||
    !Number.isSafeInteger(value.from)||!Number.isSafeInteger(value.to)||
    value.from<1||value.to>9999||value.from>value.to)throw new Error('INVALID_YEAR_RANGE');
  return {from:value.from,to:value.to};
}

export function researchFilters(source,{yearRange,workTypes}={}){
  if(!['openalex','crossref','both'].includes(source))throw new Error('INVALID_SOURCE');
  const range=normalizePublicationYearRange(yearRange);
  if(range&&source!=='openalex')throw new Error('YEAR_FILTER_PROVIDER_UNSUPPORTED');
  const types=normalizeOpenAlexWorkTypes(workTypes);
  if(types.length&&source!=='openalex')throw new Error('WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED');
  return {...(range?{yearRange:range}:{}),...(types.length?{workTypes:types}:{})};
}

// The two tool surfaces share a flat public schema and the same adapter options.
export function researchToolOptions({source='openalex',fromYear,toYear,workTypes},signal){
  const yearRange=fromYear===undefined&&toYear===undefined?undefined:{from:fromYear,to:toYear};
  return {signal,...researchFilters(source,{yearRange,workTypes})};
}

export function researchSearchParams(query,limit,provider,options){
  const filters=researchFilters(provider,options);
  const params=new URLSearchParams({query:String(query),limit:String(limit),source:provider});
  if(filters.yearRange){
    params.set('fromYear',String(filters.yearRange.from));
    params.set('toYear',String(filters.yearRange.to));
  }
  for(const workType of filters.workTypes??[])params.append('workType',workType);
  return params;
}

function filterProvenanceMismatch(){
  throw new Error('SEARCH_FILTER_PROVENANCE_MISMATCH');
}

function sameKeys(actual,expected){
  const actualKeys=Object.keys(actual).sort();
  const expectedKeys=Object.keys(expected).sort();
  return actualKeys.length===expectedKeys.length&&actualKeys.every((key,index)=>key===expectedKeys[index]);
}

export function assertResearchFilterProvenance(meta,source,options={}){
  const requested=researchFilters(source,options);
  const expected={
    ...(requested.yearRange?{publicationYear:requested.yearRange}:{}),
    ...(requested.workTypes?.length?{workTypes:requested.workTypes}:{})
  };
  const expectedKeys=Object.keys(expected);
  if(expectedKeys.length===0){
    if(meta==null)return true;
    if(typeof meta!=='object'||Array.isArray(meta))filterProvenanceMismatch();
    if(!Object.hasOwn(meta,'filters'))return true;
    if(meta.filters&&typeof meta.filters==='object'&&!Array.isArray(meta.filters)&&Object.keys(meta.filters).length===0)return true;
    filterProvenanceMismatch();
  }
  if(!meta||typeof meta!=='object'||Array.isArray(meta)||meta.source!==source||
    !meta.filters||typeof meta.filters!=='object'||Array.isArray(meta.filters)||!sameKeys(meta.filters,expected)){
    filterProvenanceMismatch();
  }
  let actual;
  try{
    actual={
      ...(Object.hasOwn(meta.filters,'publicationYear')?{publicationYear:normalizePublicationYearRange(meta.filters.publicationYear)}:{}),
      ...(Object.hasOwn(meta.filters,'workTypes')?{workTypes:normalizeOpenAlexWorkTypes(meta.filters.workTypes)}:{})
    };
  }catch{
    filterProvenanceMismatch();
  }
  if(!sameKeys(actual,expected))filterProvenanceMismatch();
  if(expected.publicationYear&&(
    actual.publicationYear.from!==expected.publicationYear.from||actual.publicationYear.to!==expected.publicationYear.to
  ))filterProvenanceMismatch();
  if(expected.workTypes&&(actual.workTypes.length!==expected.workTypes.length||expected.workTypes.some((type,index)=>actual.workTypes[index]!==type)))filterProvenanceMismatch();
  return true;
}

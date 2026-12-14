const resolverPrefix=/^https?:\/\/(?:dx\.)?doi\.org\//i;

export function doiName(value){
  if(typeof value!=='string'||!value.isWellFormed()||!/^10\.\d{4,9}\/[^\s\u0000-\u001f\u007f]+$/u.test(value))return null;
  return value.replace(/[A-Z]/g,letter=>letter.toLowerCase());
}

export function queryDoi(value){
  let name=String(value??'').trim().replace(/^doi:\s*/i,'');
  if(resolverPrefix.test(name)){
    const path=name.replace(resolverPrefix,'').split(/[?#]/,1)[0];
    try{name=decodeURIComponent(path);}catch{name=path;}
  }
  return doiName(name);
}

export function doiPath(name){
  const encoded=encodeURIComponent(name);
  // Preserve DOI slashes unless a URL parser would navigate away from the requested record.
  return /\/(?:\.|\.\.)(?:\/|$)/.test(name)?encoded:encoded.replaceAll('%2F','/');
}

export function openAlexDoiUrl(value){
  // OpenAlex can expose the bare registered name after the resolver prefix, including a literal '#'.
  const name=typeof value==='string'&&doiName(value.replace(resolverPrefix,''));
  return name?'https://doi.org/'+doiPath(name):value??null;
}

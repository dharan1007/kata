const maxResponseBytes=1_048_576;

export async function discardProviderBody(response){
  // A stream may have already failed. Keep the original HTTP status or cancellation outcome.
  try{await response.body?.cancel();}catch{}
}

export async function readProviderJson(response,signal,timeoutSignal,callerSignal){
  const abortError=()=>new Error(callerSignal?.aborted?'REQUEST_CANCELLED':timeoutSignal.aborted?'UPSTREAM_TIMEOUT':'REQUEST_CANCELLED');
  if(signal.aborted){await discardProviderBody(response);throw abortError();}
  const declared=Number(response.headers?.get?.('content-length'));
  if(Number.isFinite(declared)&&declared>maxResponseBytes){await discardProviderBody(response);throw new Error('UPSTREAM_RESPONSE_TOO_LARGE');}
  if(!response.body?.getReader)throw new Error('UPSTREAM_INVALID_RESPONSE');
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(signal.aborted)throw abortError();
      if(done)break;
      size+=value.byteLength;
      if(size>maxResponseBytes){await reader.cancel();throw new Error('UPSTREAM_RESPONSE_TOO_LARGE');}
      chunks.push(value);
    }
  }catch(error){
    try{await reader.cancel();}catch{}
    if(signal.aborted)throw abortError();
    if(error?.message==='UPSTREAM_RESPONSE_TOO_LARGE')throw error;
    throw new Error('UPSTREAM_UNAVAILABLE');
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new Error('UPSTREAM_INVALID_RESPONSE');}
}

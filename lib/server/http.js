const ERROR_STATUS={INVALID_ARGUMENTS:400,INVALID_QUERY:400,INVALID_SOURCE:400,INVALID_YEAR_RANGE:400,INVALID_WORK_TYPES:400,YEAR_FILTER_PROVIDER_UNSUPPORTED:400,WORK_TYPE_FILTER_PROVIDER_UNSUPPORTED:400,INVALID_JSON:400,INVALID_TRIGGER:400,INVALID_AUTOMATION_ACTION:400,INVALID_AUTOMATION_ACTIONS:400,INVALID_TOOL_NAME:400,INVALID_PROGRAM:400,INVALID_WORKSPACE:400,INVALID_COMMAND:400,INVALID_PRIORITY:400,INVALID_TAG:400,INVALID_NOTE:400,INVALID_WORK_ID:400,INVALID_COMMAND_KIND:400,DEMO_STRUCTURE_MISMATCH:400,DEMO_TYPE_MISMATCH:400,STALE_PREVIEW:409,TOOL_NOT_FOUND:404,UNKNOWN_WORK:409,WORK_NOT_SAVED:409,UPSTREAM_RATE_LIMITED:429,UPSTREAM_TIMEOUT:504,UPSTREAM_UNAVAILABLE:502,UPSTREAM_INVALID_RESPONSE:502,UPSTREAM_RESPONSE_TOO_LARGE:502,REQUEST_CANCELLED:499,TOOL_DEPTH_EXCEEDED:400};
export function method(req,res,allowed){if(!allowed.includes(req.method)){res.setHeader('Allow',allowed.join(', '));res.status(405).json({ok:false,error:{code:'METHOD_NOT_ALLOWED',message:'Method not allowed'}});return false;}return true;}
export function send(res,status,data,headers={}){for(const[k,v]of Object.entries(headers))res.setHeader(k,v);res.setHeader('Content-Type','application/json; charset=utf-8');return res.status(status).json(data);}
export async function readJsonBody(req,maxBytes=131072){
  const declared=Number(req.headers?.['content-length']??req.headers?.['Content-Length']??0); if(Number.isFinite(declared)&&declared>maxBytes){const e=new Error('PAYLOAD_TOO_LARGE');e.status=413;throw e;}
  if(req.body!=null){const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);if(Buffer.byteLength(raw)>maxBytes){const e=new Error('PAYLOAD_TOO_LARGE');e.status=413;throw e;}if(typeof req.body==='object')return req.body;try{return JSON.parse(raw);}catch{throw new Error('INVALID_JSON');}}
  const chunks=[];let totalBytes=0;
  for await(const chunk of req){
    const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    totalBytes+=bytes.length;
    if(totalBytes>maxBytes){const e=new Error('PAYLOAD_TOO_LARGE');e.status=413;throw e;}
    chunks.push(bytes);
  }
  if(!totalBytes)return{};
  let raw;
  try{raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(chunks,totalBytes));}catch{throw new Error('INVALID_JSON');}
  try{return JSON.parse(raw);}catch{throw new Error('INVALID_JSON');}
}
export function errorResponse(res,error){const code=error?.message||'INTERNAL_ERROR',status=error?.status??ERROR_STATUS[code]??500;const message=status>=500&&!code.startsWith('UPSTREAM_')?'Internal server error':code;return send(res,status,{ok:false,error:{code,message,...(error?.details?{details:error.details}:{})}});}
export function queryParam(req,name){try{return new URL(req.url??'/', 'https://kata.local').searchParams.get(name);}catch{return null;}}
export function queryParams(req,name){try{return new URL(req.url??'/', 'https://kata.local').searchParams.getAll(name);}catch{return[];}}

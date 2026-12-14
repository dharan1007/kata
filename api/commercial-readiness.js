import {method,send} from '../lib/server/http.js';

export default function handler(req,res){
  if(!method(req,res,['GET']))return;
  return send(res,410,{ok:false,error:{code:'ENDPOINT_RETIRED',message:'KATA no longer offers a commercial SaaS control plane. The KATA core is free and open source.'}},{'Cache-Control':'public, max-age=3600','Deprecation':'true','X-Content-Type-Options':'nosniff'});
}

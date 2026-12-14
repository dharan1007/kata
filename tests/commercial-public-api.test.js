import test from 'node:test';
import assert from 'node:assert/strict';
import pricingHandler from '../api/pricing.js';
import readinessHandler from '../api/commercial-readiness.js';

function response(){return{headers:{},statusCode:null,body:null,setHeader(name,value){this.headers[String(name).toLowerCase()]=String(value);},status(code){this.statusCode=code;return this;},json(value){this.body=value;return this;}};}
test('public access API exposes exactly one zero-cost KATA plan',()=>{
  const req={method:'GET',headers:{},url:'/api/pricing'},res=response();pricingHandler(req,res);assert.equal(res.statusCode,200);assert.equal(res.body.ok,true);assert.deepEqual(res.body.plans.map(({id,priceInrMonthly})=>({id,priceInrMonthly})),[{id:'free',priceInrMonthly:0}]);const serialized=JSON.stringify(res.body);assert.doesNotMatch(serialized,/developer|team|enterprise|razorpay|plan_[A-Za-z0-9]+|checkout|commercial support/i);assert.match(res.headers['cache-control'],/s-maxage=300/);
});

test('retired commercial readiness API clearly states the free product boundary',()=>{
  const req={method:'GET',headers:{},url:'/api/readiness/commercial'},res=response();readinessHandler(req,res);assert.equal(res.statusCode,410);assert.equal(res.body.error.code,'ENDPOINT_RETIRED');assert.match(res.body.error.message,/free and open source/i);assert.equal(res.headers.deprecation,'true');
});

test('commercial public APIs reject unsupported methods',()=>{
  for(const handler of [pricingHandler,readinessHandler]){const req={method:'POST',headers:{},url:'/'},res=response();handler(req,res);assert.equal(res.statusCode,405);assert.equal(res.body.error.code,'METHOD_NOT_ALLOWED');}
});

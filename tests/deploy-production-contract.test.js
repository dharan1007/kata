import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {REQUIRED_DEPLOYMENT_ROUTES} from '../scripts/release-contract.mjs';

const production=await readFile(new URL('../docs/PRODUCTION.md',import.meta.url),'utf8');
const readme=await readFile(new URL('../README.md',import.meta.url),'utf8');

test('release contract requires free-only pricing metadata and omits retired commercial readiness',()=>{
  const routes=new Set(REQUIRED_DEPLOYMENT_ROUTES.map(({method,path})=>`${method} ${path}`));
  assert.ok(routes.has('GET /api/pricing'));
  assert.ok(routes.has('GET /api/health'));
  assert.ok(routes.has('GET /release.json'));
  assert.ok(routes.has('GET /integrity.json'));
  assert.equal(routes.has('GET /api/readiness/commercial'),false);
  assert.doesNotMatch(JSON.stringify(REQUIRED_DEPLOYMENT_ROUTES),/commercial plan|billing|checkout/i);
});

test('operator and user docs do not require commercial readiness or imply hosted capacity is unlimited',()=>{
  assert.match(production,/free-only access record/i);
  assert.match(production,/does not promise unlimited free managed organizational hosting/i);
  assert.match(production,/ENDPOINT_RETIRED/);
  assert.doesNotMatch(readme,/source-bound commercial readiness evidence|commercial readiness together/i);
});

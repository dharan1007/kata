import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createReleaseContract} from '../scripts/release-contract.mjs';

const root=new URL('../',import.meta.url);
const read=path=>fs.readFileSync(new URL(path,root),'utf8');

test('Cloudflare Pages release provenance binds its system SHA, repository and branch',()=>{
  const sha='A'.repeat(40);
  const source=createReleaseContract({CF_PAGES:'1',CF_PAGES_COMMIT_SHA:sha,CF_PAGES_BRANCH:'main',KATA_SOURCE_REPOSITORY:'dharan1007/kata'}).source;
  assert.equal(source.sha,sha.toLowerCase());
  assert.equal(source.provenance,'source-bound');
  assert.equal(source.authority,'cloudflare-pages');
  assert.equal(source.repository,'dharan1007/kata');
  assert.equal(source.ref,'main');
  assert.equal(source.verification.providerBound,true);
  assert.equal(createReleaseContract({CF_PAGES:'0',CF_PAGES_COMMIT_SHA:sha,CF_PAGES_BRANCH:'main',KATA_SOURCE_REPOSITORY:'dharan1007/kata'}).source.provenance,'unverified');
});

test('clean verification builds distribution before tests and Pages uses only explicit app redirects',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.match(pkg.scripts.check,/npm run build && npm test && npm run static-check/);
  const redirects=read('scripts/build.mjs');
  assert.match(redirects,/spaRoutes\.map\(route=>`\$\{route\} \/index\.html 200`\)/);
  assert.equal(/spaRoutes[^\n]*\*|spaRoutes[^\n]*\/api/.test(redirects),false);
});

test('installable package maps Node 24 CLI and worker while excluding retired internals',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.equal(pkg.engines.node,'24.x');
  assert.equal(pkg.bin.kata,'./bin/kata.mjs');
  assert.equal(pkg.bin['kata-worker'],'./bin/kata-worker.mjs');
  assert.ok(pkg.files.includes('dist/'));
  assert.ok(pkg.files.includes('lib/runtime/'));
  assert.ok(!pkg.files.some(file=>file==='lib/'||file==='lib/commercial/'||file==='tests/'||file==='.env'));
});

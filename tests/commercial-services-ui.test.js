import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';

const read=path=>readFileSync(path,'utf8');

test('the product no longer ships paid services, CTA or checkout configuration',()=>{
  assert.equal(existsSync('services.html'),false);
  assert.equal(existsSync('src/commercial-cta.js'),false);
  const entry=read('src/main.js');
  const build=read('scripts/build.mjs');
  const vercel=read('vercel.json');
  assert.doesNotMatch(entry,/commercial-cta/);
  assert.doesNotMatch(build,/services\.html|commercial-cta|commercial-config|KATA_PAYMENT_LINK|KATA_PAYMENT_PROVIDER|checkoutConfigured/);
  assert.doesNotMatch(vercel,/"source"\s*:\s*"\/services"/);
});

test('public support and production contracts accurately describe free access and bounded hosting',()=>{
  const support=read('SUPPORT.md');
  const production=read('docs/PRODUCTION.md');
  const readme=read('README.md');
  assert.match(support,/free and open source/i);
  assert.match(support,/no paid support/i);
  assert.doesNotMatch(support,/paid workflow engagements/i);
  assert.match(production,/does not promise unlimited free managed organizational hosting/i);
  assert.match(production,/binds to loopback by default/i);
  assert.match(readme,/MIT-licensed/i);
  assert.match(readme,/shared managed hosting has finite capacity/i);
  assert.doesNotMatch(readme,/node bin\/kata\.mjs readiness|commercial readiness together|commercial deployment ready/i);
});

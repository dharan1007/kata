import assert from 'node:assert/strict';
import {test} from 'node:test';
import openapiHandler from '../api/openapi.js';
import {maskSensitiveOutput, renderApiReference} from '../src/api-reference.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[character]));

async function liveContract() {
  const response = {
    headers: new Map(),
    setHeader(name, value) { this.headers.set(name, value); },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await openapiHandler({method:'GET'}, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers.get('Content-Type'), /application\/json/);
  return response.body;
}

test('sensitive response fields and credential strings are masked by default', () => {
  const raw = {
    access_token: 'unit-test-access-token',
    authorization: 'Bearer unit-test-bearer',
    detail: 'Authorization: Bearer unit-test-in-message',
    endpoint: 'https://example.invalid/?api_key=unit-test-query',
    normal: 'public response text'
  };
  const masked = maskSensitiveOutput(raw);
  assert.doesNotMatch(masked, /unit-test-(?:access-token|bearer|in-message|query)/);
  assert.match(masked, /public response text/);
  assert.match(masked, /••••••••/);
  assert.match(maskSensitiveOutput(raw, true), /unit-test-access-token/);
});

test('developer API reference renders every live contract operation in-page', async () => {
  const spec = await liveContract();
  const html = renderApiReference(spec, esc, 'https://kata.example');
  const expected = Object.entries(spec.paths).reduce((total, [, path]) =>
    total + ['get','post','put','patch','delete'].filter(method => path[method]).length, 0);
  assert.equal((html.match(/class="api-operation"/g) ?? []).length, expected);
  assert.match(html, /href="\/api\/openapi" download=/);
  assert.doesNotMatch(html, /target="_blank"/);
  assert.match(html, /id="api-op-search-get"/);
  assert.match(html, /name="query"/);
  assert.match(html, /name="workType" multiple/);
});

test('MCP example starts without a credential and masks the optional token field', async () => {
  const spec = await liveContract();
  const html = renderApiReference(spec, esc, 'https://kata.example');
  assert.match(html, /id="api-mcp-token" type="password"/);
  assert.match(html, /Show token in the code example/);
  assert.match(html, /MCP-Protocol-Version:/);
  assert.doesNotMatch(html, /Authorization: Bearer/);
});

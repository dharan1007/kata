import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';

test('product source preserves all ten routes and no inline event handlers',()=>{const app=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');for(const route of ['/dashboard','/research','/automations','/teach','/tools','/developers','/activity','/learn','/settings'])assert.match(app,new RegExp(route.replace('/','\\/')));const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.doesNotMatch(html,/\son[a-z]+\s*=/i);assert.doesNotMatch(html,/style\s*=/i);});

test('developer MCP request example is generated from the OpenAPI contract and stays masked',()=>{
  const app=fs.readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const reference=fs.readFileSync(new URL('../src/api-reference.js',import.meta.url),'utf8');
  const build=fs.readFileSync(new URL('../scripts/build.mjs',import.meta.url),'utf8');
  assert.ok(app.includes('renderApiReference(apiReference,esc)'));
  assert.ok(reference.includes('Accept: application/json, text/event-stream'));
  assert.ok(reference.includes('MCP-Protocol-Version: '));
  assert.ok(reference.includes('io.modelcontextprotocol/protocolVersion'));
  assert.ok(reference.includes('id="api-mcp-token" type="password"'));
  assert.ok(reference.includes('data-mcp-example'));
  assert.ok(build.includes('src/api-reference.js'));
});

test('README MCP request example includes the required Streamable HTTP Accept contract',()=>{
  const readme=fs.readFileSync(new URL('../README.md',import.meta.url),'utf8');
  const start=readme.indexOf('A valid tool call is:');
  assert.notEqual(start,-1,'README MCP tool-call example must exist');
  const example=readme.slice(start,start+900);
  assert.match(example,/Content-Type: application\/json/);
  assert.match(example,/Accept: application\/json, text\/event-stream/);
});

test('browser source prefers document.modelContext and retains the transitional navigator fallback',()=>{const src=fs.readFileSync(new URL('../src/webmcp.js',import.meta.url),'utf8');const documentIndex=src.indexOf('document?.modelContext');const navigatorIndex=src.indexOf('navigator?.modelContext');assert.notEqual(documentIndex,-1);assert.notEqual(navigatorIndex,-1);assert.ok(documentIndex<navigatorIndex,'document.modelContext must remain the canonical first choice');});

test('browser WebMCP canonical contract module is packaged as an integrity-bound production asset',()=>{
  const build=fs.readFileSync(new URL('../scripts/build.mjs',import.meta.url),'utf8');
  const webmcp=fs.readFileSync(new URL('../src/webmcp.js',import.meta.url),'utf8');
  assert.match(webmcp,/\.\.\/lib\/shared\/tool-contracts\.js/);
  assert.match(build,/lib\/shared\/tool-contracts\.js/);
});

test('public api directory contains only the explicitly reviewed production endpoint modules',()=>{
  const apiDir=new URL('../api/',import.meta.url);
  const entries=fs.readdirSync(apiDir,{withFileTypes:true});
  assert.deepEqual(entries.filter(e=>e.isDirectory()).map(e=>e.name),[],'helper libraries must live outside /api so Vercel cannot expose them as routes');
  const endpointNames=entries.filter(e=>e.isFile()&&e.name.endsWith('.js')).map(e=>e.name).sort();
  assert.deepEqual(endpointNames,['agents.js','capabilities.js','commercial-readiness.js','compile.js','execute.js','health.js','invoke.js','mcp.js','openapi.js','pricing.js','search.js','triage.js']);
});
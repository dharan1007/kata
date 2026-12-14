import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createReleaseContract} from './release-contract.mjs';
import {PUBLIC_BASE_URL} from '../lib/shared/public-base-url.js';

const execFileAsync=promisify(execFile);
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const out=path.join(root,'dist');

async function inspectSource(){
  try{
    const head=await execFileAsync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
    const status=await execFileAsync('git',['status','--porcelain=v1','--untracked-files=all'],{cwd:root,encoding:'utf8'});
    return {sourceHeadSha:head.stdout.trim(),sourceClean:status.stdout.trim().length===0};
  }catch{return {sourceHeadSha:null,sourceClean:null};}
}
const sourceEvidence=await inspectSource();
await fs.rm(out,{recursive:true,force:true});
await fs.mkdir(path.join(out,'src'),{recursive:true});

const assets=[
  'index.html','style.css','silk.css','instructions.css','robots.txt','googleb5f99c9024a083a5.html','google08be17c89ee2cb1c.html','sitemap.xml','llms.txt','623a2af1f2039923c6269f1be9a52aa9.txt','pricing.html',
  'verify-ai-citations.html','openalex-mcp.html','citation-audit-manifest.html','citation-audit.css',
  'fonts/doto-latin-900-normal.woff2','fonts/doto-LICENSE.txt',
  'fonts/instrument-serif-latin-400-normal.woff2','fonts/instrument-serif-latin-400-italic.woff2',
  'fonts/instrument-serif-LICENSE.txt',
  'src/landing.js','src/instructions.js','src/guide-topics.js','src/api-reference.js','src/citation-audit.js',
  'src/main.js','src/app.js','src/webmcp.js','src/runtime-probe.js','src/api-discovery.js','src/api-adapter.js','src/api-execution.js','src/mcp-adapter.js','src/workflow-studio.js','src/library.js','src/workspace-store.js','lib/shared/tool-contracts.js','lib/shared/openalex-work-types.js','lib/shared/research-filters.js','lib/shared/schema.js','lib/shared/mcp-trace-context.js','lib/shared/workspace-commands.js','lib/shared/research-graph.js'];
const extensionAssets=['popup.html','popup.js','popup.css','README.md'];
const integrity={version:'3.0.0',generatedAt:new Date().toISOString(),assets:{}};
async function emit(rel,bytes){const dst=path.join(out,rel);await fs.mkdir(path.dirname(dst),{recursive:true});await fs.writeFile(dst,bytes);integrity.assets[`/${rel}`]={sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};}
for(const rel of assets)await emit(rel,await fs.readFile(path.join(root,rel)));
for(const rel of extensionAssets)await emit(`extension/${rel}`,await fs.readFile(path.join(root,'extension',rel)));
const extensionManifest=JSON.parse(await fs.readFile(path.join(root,'extension/manifest.json'),'utf8'));
extensionManifest.host_permissions=PUBLIC_BASE_URL?[PUBLIC_BASE_URL+'/*']:[];
await emit('extension/manifest.json',Buffer.from(JSON.stringify(extensionManifest,null,2)));
await emit('extension/public-base-url.js',Buffer.from('export const PUBLIC_BASE_URL = '+JSON.stringify(PUBLIC_BASE_URL)+';\n'));
const workerSource=await fs.readFile(path.join(root,'extension/service-worker.js'),'utf8');
const rewrites=[['../src/runtime-probe.js','./runtime-probe.js'],['../src/api-discovery.js','./api-discovery.js'],['../src/api-adapter.js','./api-adapter.js'],['../src/api-execution.js','./api-execution.js'],['../src/mcp-adapter.js','./mcp-adapter.js'],['../lib/shared/public-base-url.js','./public-base-url.js']];
let packagedWorker=workerSource;
for(const [from,to] of rewrites){const next=packagedWorker.replace(from,to);if(next===packagedWorker)throw new Error(`Extension worker canonical import rewrite did not apply: ${from}`);packagedWorker=next;}
await emit('extension/service-worker.js',Buffer.from(packagedWorker));
for(const rel of ['runtime-probe.js','api-discovery.js','api-adapter.js','api-execution.js','mcp-adapter.js'])await emit(`extension/${rel}`,await fs.readFile(path.join(root,'src',rel)));

const integrityBytes=Buffer.from(JSON.stringify(integrity,null,2));
const integritySha256=createHash('sha256').update(integrityBytes).digest('hex');
const releaseEnv={...process.env};
if(!releaseEnv.GITHUB_SHA&&!releaseEnv.VERCEL_GIT_COMMIT_SHA&&!releaseEnv.KATA_SOURCE_SHA&&sourceEvidence.sourceHeadSha)releaseEnv.KATA_SOURCE_SHA=sourceEvidence.sourceHeadSha;
const release=createReleaseContract(releaseEnv,{...sourceEvidence,integritySha256,integrityBytes:integrityBytes.length});
await fs.writeFile(path.join(out,'integrity.json'),integrityBytes);
await fs.writeFile(path.join(out,'release.json'),JSON.stringify(release,null,2));
await fs.writeFile(path.join(out,'_headers'),`/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Origin-Agent-Cluster: ?1\n  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload\n`);
console.log(`Built ${Object.keys(integrity.assets).length} canonical static assets with SHA-256 integrity manifest and release provenance contract (${release.source.provenance}, integrity-bound).`);

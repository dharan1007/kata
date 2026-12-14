import {execFileSync} from 'node:child_process';
import {mkdtemp,copyFile,rm,stat,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const options={cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']};
await stat(path.join(root,'dist','release.json'));
await stat(path.join(root,'dist','integrity.json'));
const npmExecPath=process.env.npm_execpath;
if(!npmExecPath)throw Error('RUN_VIA_NPM');
const tempRoot=await mkdtemp(path.join(os.tmpdir(),'kata-package-check-'));
try{
  const packOutput=execFileSync(process.execPath,[npmExecPath,'pack','--ignore-scripts','--json','--pack-destination',tempRoot],options);
  let packed;
  try{packed=JSON.parse(packOutput);}catch{throw new Error('PACKAGE_MANIFEST_INVALID_JSON');}
  const packageName=packed[0]?.filename;
  if(!packageName)throw new Error('PACKAGE_ARCHIVE_MISSING');
  const files=new Set((packed[0]?.files??[]).map(entry=>entry.path.replaceAll('\\','/')));
  const required=['package.json','README.md','LICENSE','server.mjs','bin/kata.mjs','bin/kata-worker.mjs','bin/kata-team.mjs','bin/kata-browser.mjs','lib/runtime/team-workspace.js','docs/TEAM.md','dist/index.html','dist/release.json','dist/integrity.json','dist/src/workflow-studio.js','dist/src/library.js','dist/src/workspace-store.js','dist/lib/shared/workspace-commands.js','dist/lib/shared/research-graph.js','lib/runtime/runner.js','lib/server/engine.js','lib/shared/public-plans.js','lib/compiler/index.js','lib/kir/index.js','lib/trace/index.js','lib/verifier/index.js','api/health.js','docs/DEPLOYMENT.md','docs/WORKER.md'];
  for(const file of required)if(!files.has(file))throw new Error(`PACKAGE_FILE_MISSING:${file}`);
  const forbidden=/^(?:lib\/commercial\/|lib\/platform\/|tests\/|functions\/|\.github\/|research\/|output\/|extension\/|assets\/)|(^|\/)(?:\.env(?:\.|$)|secrets?\/)|\.(?:pem|key|p12|pfx)$/i;
  for(const file of files)if(forbidden.test(file))throw new Error(`PACKAGE_FILE_FORBIDDEN:${file}`);
  const installRoot=path.join(tempRoot,'empty-prefix');
  const archive=path.join(tempRoot,packageName);
  execFileSync(process.execPath,[npmExecPath,'install','--offline','--ignore-scripts','--no-save','--no-audit','--no-fund','--prefix',installRoot,archive],options);
  const installed=path.join(installRoot,'node_modules','kata-webmcp');
  await import(pathToFileURL(path.join(installed,'server.mjs')).href);
  const cli=execFileSync(process.execPath,[path.join(installed,'bin','kata.mjs'),'--help'],{cwd:installRoot,encoding:'utf8'});
  const worker=execFileSync(process.execPath,[path.join(installed,'bin','kata-worker.mjs'),'--help'],{cwd:installRoot,encoding:'utf8'});
  if(!cli.includes('KATA CLI')||!worker.includes('KATA local research worker'))throw new Error('PACKAGE_BIN_SMOKE_FAILED');
  const releases=path.join(root,'artifacts','release');
  await mkdir(releases,{recursive:true});
  if(packageName!==path.basename(packageName)||!packageName.endsWith('.tgz'))throw Error('INVALID_ARCHIVE_NAME');
  await copyFile(archive,path.join(releases,packageName));
  console.log(`Package install passed: ${files.size} archive entries installed into an empty prefix; CLI and worker entry points responded; retired internals and secret paths absent.`);
}finally{
  const resolved=path.resolve(tempRoot),base=path.resolve(os.tmpdir());
  if(!resolved.startsWith(`${base}${path.sep}`))throw new Error('PACKAGE_TEMP_PATH_ESCAPE');
  await rm(resolved,{recursive:true,force:true});
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

const workflowPath=fileURLToPath(new URL('../.github/workflows/publish-mcp-registry.yml',import.meta.url));
const workflowExists=fs.existsSync(workflowPath);
const workflow=workflowExists?fs.readFileSync(workflowPath,'utf8'):'';
const skipReason=workflowExists?false:'No MCP Registry publication workflow is checked in on this branch.';

test('MCP Registry publication is downstream of verified production deployment',{skip:skipReason},()=>{
  assert.match(workflow,/workflows:\s*\["KATA Production Deploy"\]/);
  assert.doesNotMatch(workflow,/workflows:\s*\["KATA Release Gate"\]/);
  assert.match(workflow,/release\.json/);
  assert.match(workflow,/release\.get\('source', \{\}\)\.get\('sha'\)/);
  assert.match(workflow,/release\.get\('source', \{\}\)\.get\('provenance'\)/);
  assert.match(workflow,/health\.get\('version'\) == server\['version'\]/);
});

test('existing immutable Registry versions are metadata-verified instead of blindly skipped',{skip:skipReason},()=>{
  assert.match(workflow,/Registry entry exists but immutable metadata differs/);
  assert.match(workflow,/immutable_fields = \('name', 'title', 'description', 'version', 'repository', 'remotes'\)/);
  assert.match(workflow,/raise SystemExit\(2\)/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {savedWorksRis} from '../src/app.js';

test('citation export rejects empty libraries and incomplete stored metadata',()=>{
  assert.throws(()=>savedWorksRis({savedWorks:{},knownWorks:{}}),/EMPTY_LIBRARY/);
  const id='10.1146/annurev-environ-012320-083623';
  assert.throws(()=>savedWorksRis({savedWorks:{[id]:{}},knownWorks:{}}),/INCOMPLETE_LIBRARY/);
});
test('line separators cannot add RIS fields and workspace notes stay private',()=>{
  const id='10.1146/annurev-environ-012320-083623';
  const text=savedWorksRis({
    savedWorks:{[id]:{note:'private annotation'}},
    knownWorks:{[id]:{title:'\r\nER  - \u2028TY  - ',doi:'https://doi.org/'+id}}
  });
  assert.equal(text.split('\r\n').filter(line=>line.startsWith('TY  - ')).length,1);
  assert.equal(text.split('\r\n').filter(line=>line.startsWith('ER  - ')).length,1);
  assert.ok(text.includes('DO  - '+id+'\r\n'));
  assert.ok(!text.includes('private annotation'));
});

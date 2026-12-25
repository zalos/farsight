import { test } from 'node:test';
import assert from 'node:assert/strict';
const M = await import('../public/app/lib/function-references.js');

test('review 3: reference-only impact stays readable, apart from execution relations and widening', () => {
  const reference = { kind: 'references', from: 'registry', to: 'save' };
  const call = { kind: 'calls', from: 'root', to: 'registry' };
  const report = {
    hops: [],
    direction: 'upstream',
    references: [{ nodeId: 'registry', name: 'Registry', via: { loc: { path: 'orders.ts', line: 4 } } }],
  };
  assert.equal(M.impactReportState(report), 'references');
  assert.deepEqual(M.relationEdges([reference, call]), [call]);
  assert.deepEqual([...M.focusNeighbourhood([reference, call], 'save', 3)], ['save']);
  assert.deepEqual([...M.focusNeighbourhood([reference, call], 'root', 1)], ['root', 'registry']);
  const html = M.referenceSectionHtml(report, {
    escape: (s: string) => s,
    word: (key: string) => key,
    tip: () => '',
    professional: true,
  });
  assert.match(html, /impact.references.only/);
  assert.match(html, /impact.references.by/);
  assert.match(html, /Registry/);
  assert.match(html, /orders.ts:4/);
  assert.doesNotMatch(html, /impact.none/);
  assert.equal(M.impactReportState({ hops: [], references: [] }), 'none');
  assert.equal(M.impactReportState({ hops: [{}], references: [] }), 'ok');
});

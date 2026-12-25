import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, flowSummary, tourOf, tourLines, countedProblems, type GraphNode } from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';

function fixture() {
  const f = gateListFixture(0, false);
  const unknown: GraphNode = {
    id: 'app::unknown::GET /api/items?:query',
    kind: 'unknown',
    name: 'GET /api/items?:query',
    tags: ['http', 'unresolved'],
  };
  const external: GraphNode = {
    id: 'app::external::Acme ERP',
    kind: 'external',
    name: 'Acme ERP',
    tags: [],
    external: { kind: 'http', source: 'config' },
  };
  f.nodes.push(unknown, external);
  f.edges.push(
    {
      id: 'unmatched',
      kind: 'http',
      from: f.handler,
      to: unknown.id,
      resolution: { status: 'unresolved', technique: 'fetch→route', confidence: 'LOW' },
    },
    { id: 'known', kind: 'http', from: f.handler, to: external.id },
  );
  const index = buildIndex(f.nodes, f.edges);
  return { ...f, index, tour: tourOf(index, f.flow)! };
}
test('an unmatched request is counted in technical details and never named as an outside system', () => {
  const f = fixture(),
    text = tourLines(f.tour).join('\n');
  assert.match(text, /1 request destination this build could not match/);
  assert.doesNotMatch(text, /It reaches[^\n]*(?:items|query)/);
  const c = f.tour.stops.flatMap((s) => s.clauses).find((c) => c.key === 'tour.screen.unmatchedRequests')!;
  assert.equal(c.counted!.n, 1);
  assert.equal(c.counted!.bizUnit, undefined);
  assert.deepEqual(countedProblems(c.counted!), []);
});
test('business tours omit unmatched request details while keeping the known external', () => {
  const f = fixture(),
    text = tourLines(f.tour, { business: true }).join('\n');
  assert.doesNotMatch(text, /request destination this build could not match|api.items|query/i);
  assert.match(text, /It reaches Acme erp\./i);
});

test('journey system rows keep an unknown request in the source code, outside the third-party set', () => {
  const f = fixture(),
    summary = flowSummary(f.index, f.flow)!.sum;
  assert.deepEqual(
    summary.system.externals.map((n) => n.id),
    ['app::external::Acme ERP'],
  );
  const unknown = summary.system.timeline.find((n) => n.nodeId === 'app::unknown::GET /api/items?:query')!;
  assert.equal(unknown.kind, 'step');
});

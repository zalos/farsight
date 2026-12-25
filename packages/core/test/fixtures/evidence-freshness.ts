import { buildIndex, setFreshnessMeta } from '../../dist/index.js';
import type { GraphNode, GraphEdge, JourneyTree, TestRun } from '../../dist/index.js';

export const OLD = 'a'.repeat(40), HEAD = 'c'.repeat(40), FLOW = 'shop::flow::place-order';
export function evidenceFixture(freshness: TestRun['freshness'], runLevel = true) {
  const page = 'shop::page::orders', report = 'shop::test::orders';
  const nodes: GraphNode[] = [
    { id: FLOW, kind: 'flow', name: 'Place an order', tags: [], design: { id: 'place-order', status: 'both' } },
    { id: page, kind: 'page', name: 'Orders', tags: [], loc: { repo: 'shop', path: 'orders.tsx', line: 1 }, design: { id: 'orders', status: 'both' } },
    { id: report, kind: 'test', name: runLevel ? 'order coverage' : 'places an order', tags: ['test'], test: {
      level: 'e2e', runner: 'playwright', suite: [], file: 'orders.spec.ts', runLevel,
      run: { id: 'orders', at: '2026-12-01T00:00:00Z', status: runLevel ? 'unknown' : 'passed', freshness,
        stale: freshness === 'changed', ...(freshness !== 'unknown' ? { sourceDigest: 'recorded', commit: freshness === 'changed' ? OLD : HEAD } : {}),
        ...(freshness === 'changed' ? { changedBy: 'commit' } : {}) },
    } },
  ];
  const edges: GraphEdge[] = [
    { id: 'screen', kind: 'renders', from: FLOW, to: page },
    { id: 'coverage', kind: 'covers', from: report, to: page, meta: { evidence: 'observed', runId: 'orders', lines: 3 } },
  ];
  const index = buildIndex(nodes, edges);
  setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 1, sourceHash: 'current' } } });
  const tree = { storylines: [{ id: 'orders', name: 'Orders', repo: 'shop', journeys: [{
    nodeId: FLOW, id: 'place-order', name: 'Place an order', repo: 'shop', built: 1, total: 1, status: 'both', screens: [], docs: [], operations: [],
  }], branches: [] }] } as unknown as JourneyTree;
  return { index, tree, page };
}

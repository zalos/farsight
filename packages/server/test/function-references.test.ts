import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeySummary, type GraphNode, type GraphEdge } from '@farsight/core';
const { buildCodemapIndex, foldGroups } = await import('../public/app/lib/codemap-model.js');
const { streetModel } = await import('../public/app/lib/map-model.js');

const nodes: GraphNode[] = ['registry', 'save'].map((name) => ({
  id: `orders::${name}`,
  name,
  kind: 'function',
  tags: [],
  loc: { repo: 'orders', path: `${name}.ts`, line: 1 },
}));
const reference: GraphEdge = { id: 'ref', kind: 'references', from: nodes[0]!.id, to: nodes[1]!.id };

test('the shipped code-map fold tolerates references and a future edge kind', () => {
  const future = { ...reference, id: 'future', kind: 'future-relationship' } as unknown as GraphEdge;
  const old = buildCodemapIndex(nodes, [], {});
  const added = buildCodemapIndex(nodes, [reference, future], {});
  assert.deepEqual(added, old);
  const groups = foldGroups(nodes, 'project', {});
  assert.deepEqual(
    groups.flatMap((group: { members: GraphNode[] }) => group.members),
    nodes,
  );
});

test('the Map receives an execution-only journey when a function is referenced', () => {
  const index = buildIndex(nodes, [reference]);
  const walk = journey(index, nodes[0]!.id);
  const summary = journeySummary(index, walk, []);
  const data = { summary, entry: nodes[0], steps: walk.steps, screens: [] };
  assert.deepEqual(
    walk.steps.map((s) => s.nodeId),
    [nodes[0]!.id],
  );
  assert.doesNotThrow(() => streetModel(data, index.byId));
});

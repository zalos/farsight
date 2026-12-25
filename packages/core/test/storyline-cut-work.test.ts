import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, storylineDiff } from '../dist/index.js';
import { compareFixture, gates } from './fixtures/storyline-compare.ts';

test('classifying a capped journey bounds execution-edge inspections behind its cut records', (t) => {
  const a = gates(compareFixture('uncut', 1), ['checks/publish.ts']);
  const b = gates(compareFixture('cap', 2), ['checks/publish.ts']);
  const nodes = [...b.index.byId.values()];
  const edges = [...b.index.out.values()].flat();
  for (let i = 0; i < 6000; i++) {
    const id = `app::function::unseen${i}`;
    nodes.push({ id, kind: 'function', name: `unseen${i}`, tags: [] });
    edges.push({ id: `unseen${i}`, kind: 'calls', from: 'app::route::publishDraft', to: id });
  }
  b.index = buildIndex(nodes, edges);
  const get = b.index.out.get.bind(b.index.out);
  let edgeInspections = 0;
  let unseenNodeReads = 0;
  b.index.out.get = (id: string) => {
    if (id.startsWith('app::function::unseen')) unseenNodeReads++;
    const rows = get(id);
    if (id !== 'app::route::publishDraft' || !rows) return rows;
    return new Proxy(rows, {
      get(target, key, receiver) {
        if (key === Symbol.iterator)
          return function* () {
            for (const e of target) {
              edgeInspections++;
              yield e;
            }
          };
        return Reflect.get(target, key, receiver);
      },
    });
  };
  const diff = storylineDiff(a, b, 'drafts')!;
  assert.equal(diff.deltas.find((d) => d.kind === 'gate')?.notCompared, true);
  assert.ok(edgeInspections <= 1200, `${edgeInspections} hidden execution-edge inspections`);
  assert.ok(unseenNodeReads <= 1200, `${unseenNodeReads} hidden node reads`);
  t.diagnostic(
    `hidden execution-edge inspections: ${edgeInspections}; omitted-node adjacency reads: ${unseenNodeReads}`,
  );
});

test('classifying a local depth cut also bounds its unseen continuation', (t) => {
  const a = compareFixture('uncut', 1);
  const b = compareFixture('uncut', 2);
  const aNodes = [...a.index.byId.values()],
    aEdges = [...a.index.out.values()].flat();
  const bNodes = [...b.index.byId.values()],
    bEdges = [...b.index.out.values()].flat();
  const guard = {
    id: 'app::checks.ts::requireReady',
    kind: 'guard' as const,
    name: 'requireReady',
    tags: [],
    loc: { repo: 'app', path: 'checks.ts', line: 1 },
  };
  aNodes.push(guard);
  bNodes.push(guard);
  const target = 'app::function::tail0';
  aNodes.push({ id: target, kind: 'function', name: 'tail0', tags: [] });
  aEdges.push(
    { id: 'short', kind: 'calls', from: 'app::route::publishDraft', to: target },
    { id: 'guard', kind: 'guards', from: guard.id, to: target },
  );
  let parent = 'app::route::publishDraft';
  for (let i = 0; i < 24; i++) {
    const id = `app::function::deep${i}`;
    bNodes.push({ id, kind: 'function', name: `deep${i}`, tags: [] });
    bEdges.push({ id, kind: 'calls', from: parent, to: id });
    parent = id;
  }
  const frontier = parent;
  for (let i = 0; i < 6000; i++) {
    const id = `app::function::tail${i}`;
    bNodes.push({ id, kind: 'function', name: `tail${i}`, tags: [] });
    bEdges.push({ id, kind: 'calls', from: frontier, to: id });
  }
  bEdges.push({ id: 'guard', kind: 'guards', from: guard.id, to: target });
  a.index = buildIndex(aNodes, aEdges);
  b.index = buildIndex(bNodes, bEdges);
  const get = b.index.out.get.bind(b.index.out);
  let inspections = 0;
  b.index.out.get = (id: string) => {
    const edges = get(id);
    if (id !== frontier || !edges) return edges;
    return new Proxy(edges, {
      get(target, key, receiver) {
        if (key === Symbol.iterator)
          return function* () {
            for (const e of target) {
              inspections++;
              yield e;
            }
          };
        return Reflect.get(target, key, receiver);
      },
    });
  };
  const diff = storylineDiff(a, b, 'drafts')!;
  assert.equal(diff.deltas.find((d) => d.kind === 'gate')?.notCompared, true);
  assert.ok(inspections <= 1200, `${inspections} local-cut edge inspections`);
  t.diagnostic(`local-cut tail edge inspections: ${inspections}`);
});

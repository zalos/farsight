import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, storylineDiff, journey } from '../dist/index.js';
import { fairFixture } from './fixtures/fair-walk.ts';

function compareGate(hidden: boolean, remove: boolean) {
  const f = fairFixture(0),
    h = f.add('function', 'handler'),
    g = f.add('guard', 'requireReview');
  f.link(f.review, h);
  f.link(g, h, 'guards');
  f.link(g, f.review, 'guards', 0, { via: 'handler', handler: h });
  f.nodes.find((n) => n.id === f.flow)!.design = { id: 'Orders', status: 'both', source: 'screens.json' };
  const design = f.add('design', 'screens.json');
  f.link(design, f.flow, 'contains');
  f.link(design, f.a, 'contains');
  f.link(design, f.b, 'contains');
  const before = { nodes: structuredClone(f.nodes), edges: structuredClone(f.edges) };
  if (hidden) {
    f.edges.splice(
      f.edges.findIndex((e) => e.from === f.a && e.to === f.review),
      1,
    );
    let at = f.a;
    for (let i = 0; i < 18; i++) {
      const n = f.add('component', `panel${i}`);
      f.link(at, n, 'renders');
      at = n;
    }
    f.link(at, f.review, 'http');
    for (let i = 0; i < 1500; i++) f.link(f.approve, f.add('function', `noise${i}`));
  }
  if (remove) f.edges.splice(0, f.edges.length, ...f.edges.filter((e) => e.kind !== 'guards'));
  const a = buildIndex(before.nodes, before.edges),
    b = buildIndex(f.nodes, f.edges);
  assert.ok(journey(a, f.flow).steps.some((s) => s.nodeId === h));
  assert.ok(journey(b, f.flow).steps.some((s) => s.nodeId === f.review));
  assert.equal(
    journey(b, f.flow).steps.some((s) => s.nodeId === h),
    !hidden,
  );
  const meta = {
    journeys: {
      app: {
        personas: [],
        groups: [],
        flows: {},
        notes: [],
        storylines: [{ id: 'orders', name: 'Orders', journeys: ['Orders'], from: 'screens.json' }],
      },
    },
  };
  const d = storylineDiff({ index: a, meta, end: { sync: 1 } }, { index: b, meta, end: { sync: 2 } }, 'orders')!;
  assert.equal(d.journeys.length, 1);
  return d.deltas.filter((x) => x.kind === 'gate');
}

test('3: a mirrored gate whose handler is hidden on one side is not a gate delta', () => {
  assert.deepEqual(compareGate(true, false), []);
});
test('3 control: a real gate removal with both handlers visible remains a single compared delta', () => {
  const d = compareGate(false, true);
  assert.equal(d.length, 1);
  assert.equal(d[0]!.change, 'removed');
  assert.ok(!d[0]!.notCompared);
});
test('3: a gate removal whose handler is hidden is not compared', () => {
  const d = compareGate(true, true);
  assert.equal(d.length, 1);
  assert.ok(d[0]!.notCompared);
});

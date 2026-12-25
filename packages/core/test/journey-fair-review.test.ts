import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, tourLines, tourOf } from '../dist/index.js';
import { fairFixture } from './fixtures/fair-walk.ts';

const ids = (j: ReturnType<typeof journey>) => new Set(j.steps.map((s) => s.nodeId));

test('W1: a reserved route keeps its server gates, reads, writes, externals and status writer before helper tails', () => {
  const f = fairFixture(0);
  const table = f.add('table', 'orders');
  const outside = f.add('external', 'carrier');
  let at = f.review;
  const path: string[] = [];
  for (let i = 0; i < 5; i++) {
    const n = f.add('function', `server${i}`);
    f.link(at, n);
    path.push(n);
    at = n;
  }
  const statusWriter = f.add('function', 'markApproved');
  f.link(at, statusWriter);
  f.nodes.find((n) => n.id === table)!.lifecycle = {
    field: 'status',
    statuses: ['APPROVED'],
    transitions: [{ by: statusWriter, to: 'APPROVED' }],
  };
  const guard = f.add('guard', 'requireReview');
  f.link(guard, at, 'guards');
  f.link(at, table, 'writes');
  f.link(at, outside, 'calls');
  for (let i = 0; i < 40; i++) {
    const op = `extra${i}`,
      r = f.route(op);
    f.nodes.find((n) => n.id === f.b)!.design!.operations!.push(op);
    f.link(f.b, r, 'http');
    for (let k = 0; k < 3; k++) f.link(r, f.add('function', `tail${i}_${k}`));
  }
  const index = buildIndex(f.nodes, f.edges),
    j = journey(index, f.flow, { maxSteps: 60 });
  assert.ok(ids(j).has(f.review));
  assert.ok(path.every((n) => ids(j).has(n)));
  assert.ok(ids(j).has(table));
  assert.ok(ids(j).has(statusWriter));
  assert.ok(ids(j).has(outside));
  assert.ok(j.steps.some((s) => s.gates.some((g) => g.id === guard)));
});

test('W2: a declared route can reserve five renders on an under-cap walk; undeclared decoration stays cut', () => {
  const f = fairFixture(0);
  f.edges.splice(
    f.edges.findIndex((e) => e.from === f.a && e.to === f.review),
    1,
  );
  let at = f.a;
  for (let i = 0; i < 5; i++) {
    const n = f.add('component', `panel${i}`);
    f.link(at, n, 'renders');
    at = n;
  }
  f.link(at, f.review, 'http');
  const extra = f.add('component', 'unrelatedDeepDecoration');
  f.link(at, extra, 'renders');
  const index = buildIndex(f.nodes, f.edges),
    j = journey(index, f.flow);
  assert.ok(ids(j).has(f.review));
  assert.ok(!ids(j).has(extra));
  assert.deepEqual(j.declaredNotReached, []);
  assert.ok(j.steps.length < 1200);
});

test('1: exhausted discovery does not consume the independent optional row-selection budget', () => {
  const f = fairFixture(0);
  f.edges.splice(0);
  const hub = f.add('function', 'hub');
  for (let i = 0; i < 5000; i++) f.link(hub, f.add('function', `node${i}`));
  for (let i = 0; i < 11; i++) {
    const op = `unreachable${i}`,
      page = f.screen(`Screen${i}`, [op]);
    f.route(op);
    f.link(f.flow, page, 'renders');
    f.link(page, hub);
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(j.steps.length, 1200);
});

test('2: repeated helper subtrees cannot displace distinct code on a replanned walk', () => {
  const f = fairFixture(0);
  f.edges.splice(0);
  const hub = f.add('function', 'shared');
  for (let i = 0; i < 60; i++) f.link(hub, f.add('function', `sharedChild${i}`));
  for (let s = 0; s < 6; s++) {
    const page = f.screen(`Screen${s}`, [`op${s}`]),
      route = f.route(`op${s}`);
    f.link(f.flow, page, 'renders');
    f.link(page, route, 'http');
    for (let i = 0; i < 60; i++) {
      const n = f.add('function', `caller${s}_${i}`);
      f.link(route, n);
      f.link(n, hub);
    }
    for (let i = 0; i < 500; i++) f.link(route, f.add('function', `distinct${s}_${i}`));
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(j.steps.length, 1200);
  assert.ok(j.cutPoints.some((c) => c.reason === 'repeat'));
  assert.ok(ids(j).size >= 927, `only ${ids(j).size} distinct nodes`);
});

test('5: duplicate setup roots cost one row, and unused rows are recycled', () => {
  const f = fairFixture(0),
    setup = f.add('function', 'boot');
  for (let i = 0; i < 1500; i++) {
    const n = f.add('function', `helper${i}`);
    f.link(f.review, n);
    f.link(n, setup, 'calls', 0, { origin: 'setup' });
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(j.steps.length, 1200);
  assert.equal(j.steps.filter((s) => s.setup).length, 1);
});

test('6/7: omitted helper is not an action and a render target reached elsewhere is not hidden', () => {
  const f = fairFixture();
  const panel = f.add('component', 'panel');
  f.link(f.a, panel, 'renders');
  f.link(panel, panel, 'renders');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow, { renderDepth: 1 });
  assert.ok(j.cutPoints.every((c) => c.actionId !== c.nodeId || c.nodeId === f.review || c.nodeId === f.approve));
  assert.ok(!j.cutPoints.some((c) => c.reason === 'render-depth' && ids(j).has(c.nodeId)));
});

test('W3: each missing declared action has its own discovery reason; separate remainder counts stay by their lists', () => {
  const f = fairFixture(1250);
  for (let i = 0; i < 5; i++) {
    const op = `notCalled${i}`;
    f.route(op);
    f.nodes.find((n) => n.id === f.a)!.design!.operations!.push(op);
  }
  const index = buildIndex(f.nodes, f.edges),
    j = journey(index, f.flow);
  assert.equal(j.declaredNotReached?.filter((a) => a.op.startsWith('notCalled')).length, 5);
  const warning = journeyCutWarning(index, j)!;
  assert.match(warning.text, /notCalled0.*no coded path found/);
  assert.match(warning.text, /\+\d+ more (?:cut places|places).*declared actions not reached:.*\+2 more actions/);
  assert.doesNotMatch(tourLines(tourOf(index, f.flow)!).join('\n'), /notCalled0[^\n]*visit limit/);
});

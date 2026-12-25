import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildIndex,
  journey,
  tourOf,
  GraphStore,
  diffGraphs,
  tourLines,
  journeySummary,
  screensFor,
} from '../dist/index.js';
import { journeyCutScreens } from '../dist/journey-cuts.js';
import { cutFixture, cutWarningFixture } from './fixtures/journey-cut.ts';
import { fairFixture, asymmetricFixture } from './fixtures/fair-walk.ts';

test("an early wide action cannot spend the later screen's action path", () => {
  const f = fairFixture();
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.steps.length, 1200);
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.deepEqual(j.declaredNotReached, []);
  assert.ok(j.cutPoints.some((c) => c.reason === 'steps' && c.parentStep >= 0 && c.actionId === f.review));
  assert.deepEqual(
    journeyCutScreens(index, JSON.parse(JSON.stringify(j))).map((s) => s.screen.id),
    [f.a],
  );
  const tour = tourOf(index, f.flow)!;
  assert.ok(tour.stops.find((s) => s.screen.id === f.b)!.clauses.every((c) => c.role !== 'warning'));
});

test('forward discovery finds a two-edge action path behind 1200 unrelated edges', () => {
  const f = fairFixture(0);
  f.edges.splice(
    f.edges.findIndex((e) => e.to === f.review),
    1,
  );
  for (let i = 0; i < 1250; i++) f.link(f.a, f.add('function', `noise${i}`));
  const client = f.add('function', 'onReview');
  f.link(f.a, client);
  f.link(client, f.review, 'http');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(j.steps.some((s) => s.nodeId === f.review));
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.deepEqual(j.declaredNotReached, []);
});

test('forward eligibility keeps alternative paths and never crosses flags, cycles or depth limits', () => {
  const f = fairFixture();
  const hidden = f.route('hiddenOrder');
  f.nodes.find((n) => n.id === f.a)!.design!.operations!.push('hiddenOrder');
  const off = f.add('function', 'off');
  const later = f.add('function', 'later');
  const setup = f.add('function', 'setup');
  f.link(f.a, off, 'calls', 0, { inactive: true, whenFlag: 'OFF', whenValue: false });
  f.link(f.a, later, 'calls', 0, { deferred: true });
  f.link(f.a, setup, 'calls', 0, { origin: 'setup' });
  for (const from of [off, later, setup]) f.link(from, hidden, 'http');
  f.link(f.review, f.a); // a real back-reference, never a discovery loop
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(!j.steps.some((s) => s.nodeId === hidden));
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.deepEqual(
    j.declaredNotReached?.map((a) => a.op),
    ['hiddenOrder'],
  );
  const shallow = journey(buildIndex(f.nodes, f.edges), f.flow, { maxDepth: 1, maxSteps: 2 });
  assert.ok(!shallow.steps.some((s) => s.nodeId === f.review || s.nodeId === f.approve));
});

test('a later helper with a newly selected descendant is expanded rather than repeat-folded', () => {
  const f = asymmetricFixture();
  const j = journey(buildIndex(f.nodes, f.edges), f.flow, { maxDepth: 6 });
  const helpers = j.steps.filter((s) => s.nodeId === f.h);
  assert.equal(helpers.length, 2);
  assert.equal(helpers[1]!.repeat, false, 'the newly eligible descendant must stay visible in the default printer');
  assert.ok(j.steps.some((s) => s.nodeId === f.g));
});

test('mirrored gates are removed only when this route occurrence emitted its handler', () => {
  const f = fairFixture(0);
  const h = f.add('function', 'handleApproval');
  const guard = f.add('guard', 'requireApproval');
  f.link(f.review, h);
  f.link(f.approve, h);
  f.link(guard, h, 'guards');
  f.link(guard, f.approve, 'guards', 1, { via: 'handler', handler: h });
  for (let i = 0; i < 50; i++) f.link(f.review, f.add('function', `wide${i}`));
  const j = journey(buildIndex(f.nodes, f.edges), f.flow, { maxSteps: 6 });
  const route = j.steps.find((s) => s.nodeId === f.approve)!;
  assert.ok(route);
  assert.ok(route.gates.some((g) => g.id === guard));
  const complete = journey(buildIndex(f.nodes, f.edges), f.flow, { maxSteps: 7 });
  assert.ok(complete.steps.find((s) => s.nodeId === f.approve)!.gates.every((g) => g.id !== guard));
});

test('over-cap action paths get declaration-order turns and every omitted frontier stays scoped', () => {
  const f = fairFixture(0);
  const operations = f.nodes.find((n) => n.id === f.a)!.design!.operations!;
  for (let i = 0; i < 30; i++) {
    const r = f.route(`action${i}`);
    operations.push(`action${i}`);
    f.link(f.a, r, 'http');
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow, { maxSteps: 12 });
  assert.equal(j.steps.length, 12);
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.ok(j.declaredNotReached!.length > 0);
  assert.ok(j.cutPoints.filter((c) => c.reason === 'steps').every((c) => c.parentStep >= 0 && c.edgeId));
});

test('journey_changed compares selected hops across an under-cap control, threshold crossing and two capped selections', () => {
  const asStore = (f: ReturnType<typeof fairFixture>) => {
    const s = new GraphStore();
    s.addFragment({ repo: 'app', nodes: f.nodes, edges: f.edges });
    return s;
  };
  const before = fairFixture(1195);
  const same = fairFixture(1195);
  assert.ok(!journey(buildIndex(before.nodes, before.edges), before.flow).truncated);
  assert.equal(diffGraphs(asStore(before), asStore(same)).counts.journey_changed, 0);
  const after = fairFixture(1196);
  assert.equal(journey(buildIndex(after.nodes, after.edges), after.flow).truncated, true);
  assert.ok(journey(buildIndex(after.nodes, after.edges), after.flow).steps.some((s) => s.nodeId === after.approve));
  // The new last helper is omitted; the selected hop sequence is unchanged even though a cut is new.
  assert.ok(
    !diffGraphs(asStore(before), asStore(after)).changes.some(
      (c) => c.kind === 'journey_changed' && c.subject.id === before.flow,
    ),
  );
  assert.ok(journey(buildIndex(after.nodes, after.edges), after.flow).cutPoints.length);
  after.edges.find((e) => e.to.endsWith('helper1195'))!.meta!.line = 0;
  assert.ok(
    diffGraphs(asStore(before), asStore(after)).changes.some(
      (c) => c.kind === 'journey_changed' && c.subject.id === before.flow,
    ),
  );
  const changed = fairFixture(1400);
  changed.edges.find((e) => e.from === changed.review)!.meta!.line = 99999;
  assert.ok(
    diffGraphs(asStore(fairFixture(1400)), asStore(changed)).changes.some(
      (c) => c.kind === 'journey_changed' && c.subject.id === changed.flow,
    ),
  );
});

test('an unused screen discovery grant is recycled to a later broad screen', () => {
  const f = fairFixture(0);
  f.edges.splice(
    f.edges.findIndex((e) => e.from === f.b && e.to === f.approve),
    1,
  );
  for (let i = 0; i < 6000; i++) f.link(f.b, f.add('function', `noise${i}`));
  const client = f.add('function', 'approveClient');
  f.link(f.b, client);
  f.link(client, f.approve, 'http');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
});

test('discovery exhaustion reports declared not walked, never no path', () => {
  const f = fairFixture(0);
  f.edges.splice(
    f.edges.findIndex((e) => e.from === f.a && e.to === f.review),
    1,
  );
  for (let i = 0; i < 5000; i++) f.link(f.a, f.add('function', `noise${i}`));
  f.link(f.a, f.review, 'http');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(!j.steps.some((s) => s.nodeId === f.review));
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.deepEqual(
    j.declaredNotReached?.map((a) => a.op),
    ['reviewOrder'],
  );
  assert.ok(j.cutPoints.some((c) => c.reason === 'steps' && c.nodeId === f.review));
});

test('alternative predecessors retain page render offsets; a cyclic detour cannot displace the valid path', () => {
  const f = fairFixture();
  f.edges.splice(
    f.edges.findIndex((e) => e.from === f.a && e.to === f.review),
    1,
  );
  const wrapper = f.add('component', 'Wrapper');
  const middle = f.add('component', 'Middle');
  const shared = f.add('component', 'Shared');
  f.link(f.a, wrapper, 'renders', 0);
  f.link(wrapper, middle, 'renders');
  f.link(middle, shared, 'renders');
  f.link(shared, f.review, 'http');
  f.link(f.a, shared, 'renders', 1);
  f.link(shared, wrapper, 'renders');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow, { renderDepth: 2 });
  assert.ok(j.steps.some((s) => s.nodeId === f.review));
  assert.ok(j.steps.some((s) => s.nodeId === f.approve));
  assert.ok(!j.cutPoints.some((c) => c.reason === 'render-depth' && j.steps.some((s) => s.nodeId === c.nodeId)));
});

test('main bytes are unchanged for under-cap depth/render/repeat controls and a plain DFS cap', () => {
  const expected = {
    'uncut': '606a82861db7c46189e1427e2e061d56fc4ec5414dfcd54849b1851efadf8c0c',
    'render-clear': 'f724e086f6ff5709269c4c946462b79234f1375a3ed4e7ddabef5f473b423358',
    'repeat': '21e77c515f28d3e5b2bcafc8f6db318d520037e681ecdee7a7af81d072eb275b',
    'cap-clear': 'cf471df49155a6a1507515b72d76f167f60dcbbeaa8749af738109f29d935ce1',
    'depth-clear': 'ebe4195a527b69c946808d7dc8fbc95081ee5aebf3e7979aae475988cb05f0ed',
  };
  for (const name of ['uncut', 'render-clear', 'repeat', 'cap-clear', 'depth-clear'] as const) {
    const f =
      name === 'cap-clear' || name === 'depth-clear' || name === 'render-clear'
        ? cutWarningFixture(name)
        : cutFixture(name);
    const index = buildIndex(f.nodes, f.edges),
      j = journey(index, f.flow),
      tour = tourOf(index, f.flow)!;
    const value = {
      journey: j,
      tour,
      text: tourLines(tour),
      business: tourLines(tour, { business: true }),
      summary: journeySummary(index, j, screensFor(index, f.flow)),
    };
    assert.equal(createHash('sha256').update(JSON.stringify(value)).digest('hex'), expected[name], name);
  }
});

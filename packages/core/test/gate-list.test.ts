import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndex,
  journey,
  journeySummary,
  screensFor,
  ask,
  askLines,
  tourOf,
  tourLines,
  countedProblems,
} from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';

test('an action groups identical gate words and keeps the six distinct places with a Counted', () => {
  const f = gateListFixture();
  const sum = journeySummary(f.index, journey(f.index, f.flow), screensFor(f.index, f.flow));
  const p = sum.segments[0]!.moments[0]!.preconditions!;
  assert.equal(p.preconditions.length, 1);
  assert.equal(p.preconditions[0]?.words, 'Order is ready');
  assert.equal(p.preconditions[0]?.placesCounted?.n, 6);
  assert.equal(p.preconditions[0]?.places?.length, 6);
  assert.equal(p.counted.n, 1);
  assert.deepEqual(countedProblems(p.counted), []);
  assert.deepEqual(countedProblems(p.preconditions[0]!.placesCounted!), []);
  assert.ok(!p.preconditions.some((g) => g.id === f.unrelated || g.places?.some((s) => s.id === f.unrelated)));
});

test('ask lists one check with its place count, and no check from the dependency-container context', () => {
  const f = gateListFixture();
  const answer = ask(f.index, 'What guards send an order?');
  const rows = answer.sections.find((s) => s.key === 'ask.sec.gates')!.rows;
  assert.equal(rows.length, 1);
  assert.match(askLines(answer).join('\n'), /6 places/);
  assert.match(askLines(answer, { business: true }).join('\n'), /6 places/);
  assert.doesNotMatch(askLines(answer).join('\n'), /Account is active/);
  assert.equal(answer.lead.find((c) => c.counted)?.counted?.n, 1);
});

test('tour hand-offs print a repeated check once with its places', () => {
  const f = gateListFixture();
  const tour = tourOf(f.index, f.flow)!;
  const handoff = tour.stops.find((s) => s.kind === 'handoff')!;
  assert.equal(handoff.clauses.filter((c) => c.role === 'need').length, 1);
  for (const business of [false, true]) {
    const text = tourLines(tour, { business }).join('\n');
    assert.match(text, /6 places/);
    assert.doesNotMatch(text, /Account is active/);
  }
});

test('same-named checks in different files keep two rows when their words differ', () => {
  const f = gateListFixture(2, false);
  f.nodes.find((n) => n.id === f.guards[1])!.precondition!.words = 'Order has a delivery address';
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(sum.segments[0]?.moments[0]?.preconditions?.preconditions.length, 2);
  assert.equal(sum.segments[0]?.counted?.gates.n, 2);
  assert.equal(sum.counted?.gates.n, 2);
});

test('a helper actually called by the action retains its gate', () => {
  const f = gateListFixture(1, false);
  const sum = journeySummary(f.index, journey(f.index, f.route), []);
  const p = sum.segments[0]?.moments[0]?.preconditions;
  assert.ok(p);
  assert.ok(p.preconditions.some((g) => g.id === f.guards[0]));
  assert.equal(p.counted.n, 1);
});

test('gates on a setup root or deferred work are outside the action path', () => {
  for (const flag of ['setup', 'deferred'] as const) {
    const f = gateListFixture(1, false);
    const edge = f.edges.find((e) => e.from === f.handler && e.to === f.helper)!;
    edge.meta = flag === 'setup' ? { origin: 'setup' } : { deferred: true };
    const index = buildIndex(f.nodes, f.edges);
    const sum = journeySummary(index, journey(index, f.route), []);
    assert.ok(
      sum.segments
        .flatMap((s) => s.moments)
        .every((m) => !m.preconditions?.preconditions.some((p) => p.id === f.guards[0])),
    );
  }
});

test('a case reaching a non-leading gate place remains in screen coverage', () => {
  const f = gateListFixture(6, false);
  f.nodes.push({
    id: 'app::test::last-place',
    kind: 'test',
    name: 'checks the last implementation',
    tags: [],
    loc: { repo: 'app', path: 'test/order.test.ts', line: 1 },
    test: { level: 'unit', runner: 'node', suite: [], file: 'test/order.test.ts' },
  });
  f.edges.push({
    id: 'covers-last',
    kind: 'covers',
    from: 'app::test::last-place',
    to: f.guards[5]!,
    meta: { evidence: 'declared' },
  });
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(sum.coverage?.segments[0]?.counts.tests.unit, 1);
});

test('a helper really called by the client action before its API call retains its check', () => {
  const f = gateListFixture(1, false);
  const client = f.nodes.find((n) => n.loc?.path === 'client.ts')!;
  f.nodes.push({
    id: 'app::client-check',
    kind: 'function',
    name: 'checkAddress',
    tags: [],
    loc: { repo: 'app', path: 'client-check.ts', line: 1 },
  });
  f.nodes.push({
    id: 'app::client-guard',
    kind: 'guard',
    name: 'requireAddress: A delivery address is provided',
    tags: [],
    loc: { repo: 'app', path: 'client-check.ts', line: 2 },
  });
  f.edges.push({ id: 'client-check', kind: 'calls', from: client.id, to: 'app::client-check', meta: { line: 0 } });
  f.edges.push({ id: 'client-guard', kind: 'guards', from: 'app::client-guard', to: 'app::client-check' });
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.ok(sum.segments[0]?.moments[0]?.preconditions?.preconditions.some((p) => p.id === 'app::client-guard'));
});

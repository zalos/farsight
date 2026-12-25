import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, tourOf, tourLines, countedProblems, type GraphNode } from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';
import { bookkeepingFixture } from './fixtures/tour-bookkeeping.ts';

test('session-guard writes are supporting work counted apart from screen data', () => {
  const f = bookkeepingFixture();
  assert.match(f.text, /It writes the session record, the audit entry record/);
  assert.doesNotMatch(f.biz, /It writes.*(?:session record|audit entry record)/);
  assert.match(f.biz, /sign-in or bookkeeping records \(2\)/);
  assert.match(f.biz, /It reads the order record/);
  const c = f.tour.stops[0]!.clauses.find((c) => c.counted?.unit === 'tour.count.recordWrites')!;
  assert.equal(c.counted!.n, 2);
  assert.deepEqual(countedProblems(c.counted!), []);
});
test('explicit bookkeeping tags apply without an identity guard', () => {
  const f = bookkeepingFixture({ marked: true });
  assert.doesNotMatch(f.biz, /It writes.*audit entry record/);
  assert.match(f.biz, /sign-in or bookkeeping records \(2\)/);
});
test('a table also written by the action remains in its business data', () => {
  const f = bookkeepingFixture({ direct: true });
  assert.match(f.biz, /It writes the session record/);
  assert.match(f.biz, /1 sign-in or bookkeeping record/);
  assert.doesNotMatch(f.biz, /It writes.*audit entry record/);
});
test('a status-read operation is never promoted to a write', () => {
  const f = bookkeepingFixture({ readOnly: true });
  assert.doesNotMatch(f.text, /It writes/);
  assert.doesNotMatch(f.biz, /record writes/);
});

test('an ordinary business guard does not turn its record writes into bookkeeping', () => {
  const f = gateListFixture(0, false);
  const guard: GraphNode = {
    id: 'app::guard::approveOrder',
    name: 'approveOrder',
    kind: 'guard',
    tags: ['action-gate'],
  };
  f.nodes.push(guard);
  f.edges = f.edges.filter((e) => e.kind !== 'writes');
  f.edges.push(
    { id: 'business-guard', kind: 'calls', from: f.handler, to: guard.id, meta: { via: 'guard' } },
    { id: 'business-write', kind: 'writes', from: guard.id, to: f.nodes.find((n) => n.kind === 'table')!.id },
  );
  const tour = tourOf(buildIndex(f.nodes, f.edges), f.flow)!;
  assert.match(tourLines(tour, { business: true }).join('\n'), /It writes the order record/);
  assert.ok(tour.stops.every((stop) => stop.clauses.every((c) => c.counted?.unit !== 'tour.count.supportWrites')));
});

test('cross-screen references follow domain data while supporting records stay counted', () => {
  const f = bookkeepingFixture({ secondScreen: true, domainWrite: true });
  const later = f.tour.stops.find((s) => s.screen.name === 'Later desk')!;
  assert.ok(later);
  const refs = later.clauses.filter((c) => c.role === 'refer');
  assert.ok(refs.some((c) => c.biz.includes('order')));
  assert.ok(refs.every((c) => !/session record|audit entry record/.test(c.biz)));
});

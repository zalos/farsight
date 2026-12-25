import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countedProblems, ask, askLines } from '../dist/index.js';
import { supportingWritesFixture } from './fixtures/supporting-writes.ts';
const supporting = (m: unknown) => (m as { supporting?: boolean }).supporting;

test('a status-moving identity-named guard is the action unless called as a guard', () => {
  for (const name of ['deactivateUser', 'signInWithPassword', 'revokeSession']) {
    const action = supportingWritesFixture('action', name);
    assert.match(action.biz, /It writes the session record/);
    assert.doesNotMatch(action.biz, /sign-in or bookkeeping/);
    assert.ok(
      action.sum.segments
        .flatMap((s) => s.markers)
        .filter((m) => m.kind === 'record')
        .every((m) => !supporting(m)),
    );
    const gate = supportingWritesFixture('gate', name);
    assert.match(gate.biz, /sign-in or bookkeeping records \(1\)/);
    assert.ok(
      gate.tour.stops
        .flatMap((s) => s.clauses)
        .filter((c) => c.role === 'data')
        .every((c) => !c.cites.includes(gate.sessions)),
    );
    assert.ok(gate.sum.segments.flatMap((s) => s.markers).some((m) => m.kind === 'record' && supporting(m)));
  }
});
test('a supporting touch cannot replace the screen that performed a domain write', () => {
  const f = supportingWritesFixture('history'),
    last = f.tour.stops.find((s) => s.screen.name === 'Session desk')!;
  assert.ok(last.clauses.some((c) => c.role === 'refer' && c.biz.includes('Sign in')));
  assert.ok(!last.clauses.some((c) => c.role === 'refer' && c.biz.includes('Order list')));
});
test('a repeat-folded direct call retains the shared helper table write as domain data', () => {
  const f = supportingWritesFixture('repeat');
  assert.ok(f.j.cutPoints?.some((c) => c.reason === 'repeat'));
  const direct = f.j.steps.find((s) => s.nodeId.endsWith('::Direct'))!;
  assert.ok(direct);
  assert.ok(
    f.sum.segments
      .flatMap((s) => s.markers)
      .some((m) => m.kind === 'record' && m.op === 'writes' && m.stepOrder > direct.order && !supporting(m)),
  );
  assert.match(f.biz, /It writes the session record/);
});
test('page groups do not classify action writes; an explicitly grouped writer does', () => {
  assert.match(supportingWritesFixture('page-group').biz, /It writes the order record/);
  assert.match(supportingWritesFixture('writer-group').biz, /sign-in or bookkeeping records \(1\)/);
});
test('each write count partitions all records into domain and supporting at one scope', () => {
  for (const shape of ['action', 'gate', 'repeat', 'writer-group'] as const) {
    const f = supportingWritesFixture(shape),
      c = f.tour.stops.flatMap((s) => s.clauses).find((c) => c.counted?.unit === 'tour.count.recordWrites')?.counted;
    assert.ok(c, shape);
    assert.deepEqual(countedProblems(c), []);
    assert.equal(c.scope, 'journey.scopeHere');
    assert.equal(
      c.breakdown!.reduce((n, p) => n + p.n, 0),
      c.n,
    );
    assert.deepEqual(
      c.breakdown!.map((p) => p.key),
      ['tour.part.domainWrites', 'tour.count.supportWrites'],
    );
  }
});
test('supporting reads stay counted beside a domain read and business citations omit supporting records', () => {
  const f = supportingWritesFixture('reads');
  assert.match(f.biz, /It reads the order record/);
  assert.match(f.biz, /1 sign-in or bookkeeping record/);
  const clauses = f.tour.stops.flatMap((s) => s.clauses).filter((c) => c.role === 'data');
  assert.ok(clauses.every((c) => !c.cites.includes(f.sessions)));
  const c = clauses.find((c) => c.counted?.unit === 'tour.count.recordReads')!.counted!;
  assert.equal(c.n, 2);
  assert.deepEqual(countedProblems(c), []);
});
test('ask business write summaries use the same domain/supporting attribution', () => {
  const f = supportingWritesFixture('history'),
    a = ask(f.index, 'what happens when list orders?', { repo: 'app' }),
    text = askLines(a, { business: true }).join('\n');
  assert.equal(a.shape, 'happens');
  assert.doesNotMatch(text, /writes the session\b/i);
  assert.match(text, /sign-in or bookkeeping/);
});

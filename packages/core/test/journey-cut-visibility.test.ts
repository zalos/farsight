import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, tourOf, tourLines } from '../dist/index.js';
import { cutFixture, cutWarningFixture } from './fixtures/journey-cut.ts';

for (const kind of ['render-clear', 'depth-clear'] as const) {
  test(`${kind}: a depth cut without a declared action lost stays recorded and prints no warning`, () => {
    const f = cutWarningFixture(kind);
    const index = buildIndex(f.nodes, f.edges);
    const j = journey(index, f.flow);
    const reason = kind === 'render-clear' ? 'render-depth' : 'depth';
    assert.ok(j.cutPoints.some((c) => c.reason === reason));
    assert.deepEqual(j.declaredNotReached, []);
    assert.equal(journeyCutWarning(index, j), undefined);
    assert.equal(journeyCutWarning(index, j, f.screen), undefined);
    const tour = tourOf(index, f.flow)!;
    assert.deepEqual(tour.notes, []);
    assert.ok(tour.stops.every((s) => s.clauses.every((c) => c.role !== 'warning')));
    for (const business of [false, true]) assert.doesNotMatch(tourLines(tour, { business }).join('\n'), /The walk for/);
    assert.ok(JSON.parse(JSON.stringify(j)).cutPoints.some((c: { reason: string }) => c.reason === reason));
  });
}

test('the same render-depth cut prints when it leaves a declared action not reached', () => {
  const f = cutFixture('render');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.cutPoints.some((c) => c.reason === 'render-depth'));
  assert.ok(j.declaredNotReached?.length);
  assert.match(journeyCutWarning(index, j)!.text, /PublishPanel \(render depth limit\).*declared actions not reached/);
  assert.ok(tourOf(index, f.flow)!.stops.some((s) => s.clauses.some((c) => c.role === 'warning')));
});

test('a call-depth cut prints when it leaves a declared action not reached', () => {
  const f = cutFixture('uncut');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow, { maxDepth: 1 });
  assert.ok(j.cutPoints.every((c) => c.reason === 'depth'));
  assert.equal(j.declaredNotReached?.length, 2);
  assert.match(journeyCutWarning(index, j)!.text, /call depth limit.*declared actions not reached/);
});

test('a visit-limit cut prints even with no declared action lost', () => {
  const f = cutWarningFixture('cap-clear');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.truncated, true);
  assert.deepEqual(j.declaredNotReached, []);
  assert.match(journeyCutWarning(index, j)!.text, /visit limit/);
  const tour = tourOf(index, f.flow)!;
  assert.ok(tour.stops.some((s) => s.clauses.some((c) => c.role === 'warning')));
  assert.doesNotMatch(tourLines(tour).join('\n'), /declared actions not reached/);
});

test('a visible depth-cut warning names only screens with a declared action lost', () => {
  const f = cutFixture('render');
  const other = 'app::page::Cosmetics';
  f.nodes.push({ id: other, kind: 'page', name: 'Cosmetic screen', tags: [] });
  f.edges.push({ id: 'other-screen', kind: 'renders', from: f.flow, to: other, meta: { line: 2 } });
  let from = other;
  for (let n = 0; n < 21; n++) {
    const id = `app::function::cosmetic${n}`;
    f.nodes.push({ id, kind: 'function', name: `cosmetic${n}`, tags: [] });
    f.edges.push({ id: `cosmetic${n}`, kind: 'calls', from, to: id });
    from = id;
  }
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.cutPoints.some((c) => c.reason === 'depth'));
  const warning = journeyCutWarning(index, j)!;
  assert.match(warning.text, /Draft settings: PublishPanel/);
  assert.doesNotMatch(warning.text, /Cosmetic|cosmetic/);
  assert.equal(journeyCutWarning(index, j, other), undefined);
  assert.ok(
    tourOf(index, f.flow)!
      .stops.find((s) => s.screen.id === other)!
      .clauses.every((c) => c.role !== 'warning'),
  );
});

test('warning names lose their trailing full stop before sentence punctuation in both registers', () => {
  const f = cutWarningFixture('punctuation');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.declaredNotReached!.at(-1)!.label, 'Permit signed-in access.');
  const warning = journeyCutWarning(index, j)!;
  for (const line of [
    warning.text,
    warning.biz,
    ...tourLines(tourOf(index, f.flow)!),
    ...tourLines(tourOf(index, f.flow)!, { business: true }),
  ]) {
    if (!line.includes('The walk for')) continue;
    assert.doesNotMatch(line, /\.\./);
    assert.match(line, /Draft settings: Permit signed-in access \(no coded path found\)\./);
    assert.match(line, /Manage drafts (?:was cut|stopped)/);
  }
});

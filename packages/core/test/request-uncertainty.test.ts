import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowSummary, tourOf, tourLines, countedProblems } from '../dist/index.js';
import { requestFixture } from './fixtures/unmatched-request.ts';

for (const server of [false, true])
  test(`unknown HTTP targets keep their ${server ? 'server' : 'client'} caller's system and never fold as helpers`, () => {
    const f = requestFixture({ server });
    const sum = flowSummary(f.index, f.flow)!.sum;
    const markers = sum.segments.flatMap((s) => s.markers);
    const caller = markers.find((m) => m.nodeId === f.caller)!;
    const target = markers.find((m) => m.nodeId === f.unknown)!;
    assert.ok(target);
    assert.equal(target.system, caller.system);
    assert.equal(target.helper, undefined);
    assert.equal(
      sum.segments.reduce((n, s) => n + s.moments.reduce((n, m) => n + m.counts.helpers, 0), 0),
      0,
    );
    assert.equal(sum.systems.filter((s) => s.kind === 'repo' && s.side === 'server').length, server ? 1 : 0);
    assert.equal(sum.systems.length, server ? 3 : 1);
  });

test('an unread host stays visible in business words without naming an outside system', () => {
  const f = requestFixture({ host: true });
  const sum = flowSummary(f.index, f.flow)!.sum;
  assert.deepEqual(sum.system.externals, []);
  assert.equal(sum.absentKinds!.external, 'notIndexed');
  const sg = sum.segments.find((s) => s.screen)!;
  assert.equal(sg.absent!.kinds[sg.markers.find((m) => m.nodeId === f.unknown)!.moment]!.external, 'notIndexed');
  const text = tourLines(tourOf(f.index, f.flow)!, { business: true }).join('\n');
  assert.match(text, /destination host was not read/);
  assert.doesNotMatch(text, /:param|It reaches/);
});

test('unmatched literal paths stay technical; distinct destinations partition into path and host gaps', () => {
  const f = requestFixture({ mixed: true });
  const tour = tourOf(f.index, f.flow)!;
  const clause = tour.stops.flatMap((s) => s.clauses).find((c) => c.key === 'tour.screen.unmatchedRequests')!;
  assert.equal(clause.counted!.n, 2);
  assert.deepEqual(
    clause.counted!.breakdown!.map((p) => p.n),
    [1, 1],
  );
  assert.deepEqual(countedProblems(clause.counted!), []);
  assert.match(clause.text, /2 request destinations/);
  assert.match(clause.text, /1 destination with path not matched/);
  assert.match(clause.text, /1 destination with host not read/);
  const relative = requestFixture();
  const relativeTour = tourOf(relative.index, relative.flow)!;
  const c = relativeTour.stops.flatMap((s) => s.clauses).find((c) => c.key === 'tour.screen.unmatchedRequests')!;
  assert.equal(c.counted!.n, 1);
  assert.match(c.text, /1 request destination/);
  assert.doesNotMatch(tourLines(relativeTour, { business: true }).join('\n'), /destination|host was not read/);
  assert.equal(flowSummary(relative.index, relative.flow)!.sum.absentKinds!.external, 'noneIndexed');
});

test('a known external keeps its name beside a host gap', () => {
  const f = requestFixture({ host: true, external: true });
  const sum = flowSummary(f.index, f.flow)!.sum;
  assert.deepEqual(
    sum.system.externals.map((n) => n.name),
    ['Acme ERP'],
  );
  const text = tourLines(tourOf(f.index, f.flow)!, { business: true }).join('\n');
  assert.match(text, /It reaches Acme ERP/);
  assert.match(text, /destination host was not read/);
});

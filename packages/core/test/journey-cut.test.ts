import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, tourOf, tourLines, t, STRINGS } from '../dist/index.js';
import { cutFixture } from './fixtures/journey-cut.ts';

test('an over-cap walk names the late declared action, including its unvisited screen, in the tour and WALK', () => {
  const f = cutFixture('cap');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.steps.length, 1200);
  assert.equal(j.truncated, true);
  assert.deepEqual(j.declaredNotReached, [
    { screenId: 'app::page::Publish settings', op: 'publishDraft', routeId: f.publish, label: 'Publish draft' },
  ]);
  const tour = tourOf(index, f.flow)!;
  assert.ok(tour.notes.some((n) => /walk.*cut.*visit limit.*not reached: Publish settings: Publish draft/i.test(n)));
  assert.ok(
    tour.stops.some((s) =>
      s.clauses.some((c) => c.warn && /not reached: Publish settings: Publish draft/.test(c.text)),
    ),
    'the WALK receives the warning as a clause it already renders',
  );
  assert.match(tourLines(tour).join('\n'), /not reached: Publish settings: Publish draft/);
  assert.match(tourLines(tour, { business: true }).join('\n'), /not reached: publish settings: publish draft/i);
});

test('the flow follows renders below a route wrapper without raising its limits', () => {
  const f = cutFixture('wrapper');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(j.steps.some((s) => s.nodeId === f.publish));
  assert.deepEqual(j.cutPoints, []);
});

test('reaching an operation on an earlier screen does not claim a later declared action was reached', () => {
  const f = cutFixture('cap');
  f.nodes.find((n) => n.name === 'Publish settings')!.design!.operations!.unshift('saveDraft');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.deepEqual(
    j.declaredNotReached?.map((a) => [a.screenId, a.op]),
    [
      ['app::page::Publish settings', 'saveDraft'],
      ['app::page::Publish settings', 'publishDraft'],
    ],
  );
});

test('render cuts are local and record every omitted render edge; a later screen still walks', () => {
  const f = cutFixture('render');
  const sibling = { id: 'app::component::OtherPanel', kind: 'component' as const, name: 'OtherPanel', tags: [] };
  const later = { id: 'app::page::Later', kind: 'page' as const, name: 'Later', tags: [] };
  f.nodes.push(sibling, later);
  f.edges.push(
    { id: 'other-panel', kind: 'renders', from: 'app::component::DraftSettings', to: sibling.id },
    { id: 'later-screen', kind: 'renders', from: f.flow, to: later.id, meta: { line: 2 } },
    { id: 'later-action', kind: 'http', from: later.id, to: f.publish },
  );
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.deepEqual(
    j.cutPoints.map((c) => [c.reason, c.nodeId]),
    [
      ['render-depth', 'app::component::PublishPanel'],
      ['render-depth', sibling.id],
    ],
  );
  assert.ok(j.steps.some((s) => s.nodeId === f.publish));
  assert.deepEqual(
    j.declaredNotReached?.map((a) => a.op),
    ['saveDraft', 'publishDraft'],
  );
});

test('every render-depth edge dropped is recorded with its reason and location, and the tour names what was not reached', () => {
  assert.equal(t('journey.cutReason.render-depth', 'professional'), 'render depth ×{n}');
  assert.ok(STRINGS['journey.cutReason.render-depth']!.define, 'the existing cut list can explain the new reason');
  const f = cutFixture('render');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.truncated, false, 'render exhaustion is local');
  assert.deepEqual(j.cutPoints, [
    {
      reason: 'render-depth',
      parentStep: 4,
      nodeId: 'app::component::PublishPanel',
      edgeId: 'renders|app::component::DraftSettings|app::component::PublishPanel',
      depth: 5,
    },
  ]);
  assert.deepEqual(
    j.declaredNotReached?.map((a) => a.op),
    ['saveDraft', 'publishDraft'],
  );
  const tour = tourOf(index, f.flow)!;
  assert.match(
    tourLines(tour).join('\n'),
    /PublishPanel \(render depth limit\).*not reached: Draft settings: Save draft; Draft settings: Publish draft/,
  );
});

test('an uncut journey and its tour print no cut warning', () => {
  const f = cutFixture('uncut');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.deepEqual(j.cutPoints, []);
  assert.equal(j.declaredNotReached, undefined);
  const tour = tourOf(index, f.flow)!;
  assert.deepEqual(tour.notes, []);
  assert.ok(tour.stops.every((s) => s.clauses.every((c) => !c.key.startsWith('tour.walk.'))));
  assert.doesNotMatch(tourLines(tour).join('\n'), /walk was cut|walk stopped|declared actions not reached/);
});

test('call depth cuts without lost declared actions and repeat-only walks remain silent', () => {
  const f = cutFixture('uncut');
  f.nodes.push(
    { id: 'app::function::shared', kind: 'function', name: 'shared', tags: [] },
    { id: 'app::function::child', kind: 'function', name: 'child', tags: [] },
  );
  f.edges.push(
    { id: 'save-shared', kind: 'calls', from: f.save, to: 'app::function::shared' },
    { id: 'publish-shared', kind: 'calls', from: f.publish, to: 'app::function::shared' },
    { id: 'shared-child', kind: 'calls', from: 'app::function::shared', to: 'app::function::child' },
  );
  const index = buildIndex(f.nodes, f.edges);
  const depth = journey(index, f.flow, { maxDepth: 2 });
  assert.ok(depth.cutPoints.some((c) => c.reason === 'depth'));
  assert.equal(journeyCutWarning(index, depth), undefined);
  assert.deepEqual(depth.declaredNotReached, []);
  const repeat = journey(index, f.flow, { maxRepeats: 0 });
  assert.equal(journeyCutWarning(index, repeat), undefined);
  assert.equal(repeat.declaredNotReached, undefined);
});

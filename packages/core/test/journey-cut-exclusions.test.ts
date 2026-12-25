import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, tourOf, tourLines } from '../dist/index.js';
import { cutFixture, cutWarningFixture } from './fixtures/journey-cut.ts';

for (const limit of ['render-clear', 'cap-clear'] as const)
  for (const unavailable of ['switched-off', 'not-built'] as const)
    test(`${limit}: a ${unavailable} declaration is not an action hidden by the walk`, () => {
      const f = cutWarningFixture(limit);
      f.nodes.find((n) => n.id === f.screen)!.design!.operations = ['saveDraft', 'publishDraft'];
      f.edges = f.edges.filter((e) => e.to !== f.publish);
      const route = f.nodes.find((n) => n.id === f.publish)!;
      if (unavailable === 'not-built') {
        delete route.loc;
        route.contract!.status = 'spec-only';
      } else {
        f.edges.push({
          id: 'off-publish',
          kind: 'http',
          from: f.screen,
          to: route.id,
          meta: { inactive: true, whenFlag: 'PUBLISH_DRAFT', whenValue: false, whenAt: 'flags.ts:1' },
        });
      }
      const index = buildIndex(f.nodes, f.edges);
      const j = journey(index, f.flow);
      assert.ok(
        j.cutPoints.some((c) => c.reason !== 'repeat'),
        'the unrelated limit stays recorded',
      );
      if (unavailable === 'switched-off') assert.ok(j.steps.some((s) => s.nodeId === route.id && s.switchedOff));
      assert.deepEqual(j.declaredNotReached, []);
      if (limit === 'render-clear') {
        assert.equal(journeyCutWarning(index, j, f.screen), undefined);
        assert.ok(tourLines(tourOf(index, f.flow)!).every((line) => !/not reached/.test(line)));
      }
    });

test('an available declaration behind the same depth limit keeps its own reason', () => {
  const f = cutWarningFixture('render-clear');
  f.edges = f.edges.filter((e) => e.id !== 'direct-action1');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.deepEqual(
    j.declaredNotReached?.map((a) => [a.op, a.reason]),
    [['publishDraft', 'no-path']],
  );
  assert.match(journeyCutWarning(index, j, f.screen)!.text, /Publish draft \(no coded path found\)/);
});

test('a switch on another screen does not hide an available action lost on this screen', () => {
  const f = cutFixture('render');
  const other = 'app::page::Other';
  f.nodes.push({
    id: other,
    name: 'Other screen',
    kind: 'page',
    tags: [],
    design: { id: 'other', status: 'both', operations: ['publishDraft'] },
  });
  f.edges.push(
    { id: 'other-screen', kind: 'renders', from: f.flow, to: other, meta: { line: 2 } },
    {
      id: 'other-off',
      kind: 'http',
      from: other,
      to: f.publish,
      meta: { inactive: true, whenFlag: 'PUBLISH_DRAFT', whenValue: false, whenAt: 'flags.ts:1' },
    },
  );
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(j.declaredNotReached?.some((action) => action.screenId === f.screen && action.op === 'publishDraft'));
  assert.ok(j.declaredNotReached?.every((action) => action.screenId !== other));
});

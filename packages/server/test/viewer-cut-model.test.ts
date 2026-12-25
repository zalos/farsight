import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeySummary, screensFor } from '@farsight/core';
import { cutFixture } from '../../core/test/fixtures/journey-cut.ts';
import { journeyCutPayload } from '../dist/journey-payload.js';
const { streetModel } = await import('../public/app/lib/map-model.js');

for (const kind of ['render', 'uncut'] as const)
  test(`the screen model ${kind === 'render' ? 'keeps declared actions as not reached' : 'keeps ordinary reached calls unchanged'}`, () => {
    const f = cutFixture(kind);
    const index = buildIndex(f.nodes, f.edges);
    const j = journey(index, f.flow);
    const summary = journeySummary(index, j, screensFor(index, f.flow));
    const payload = journeyCutPayload(j, summary, false, index) as any;
    const data = { ...payload, declaredNotReached: j.declaredNotReached, screens: screensFor(index, f.flow) };
    const model = streetModel(data, index.byId);
    const screen = model.screens.find((s: any) => s.id === f.screen)!;
    assert.strictEqual(
      screen.chips.calls,
      summary.segments.find((s) => s.screen?.id === f.screen)!.counted?.actions,
      'the reached-action count is unchanged',
    );
    if (kind === 'render') {
      assert.ok(screen.walkCut);
      for (const action of j.declaredNotReached ?? []) {
        if (action.screenId !== screen.id) continue;
        const call = screen.calls.find((c: any) => c.nodeId === action.routeId || c.operationId === action.op);
        assert.ok(call, 'each resolved declared action remains listed');
        assert.equal(call.notReached, true);
        assert.equal(call.evidence, 'declared');
      }
    } else {
      assert.equal(screen.walkCut, undefined);
      assert.equal(
        screen.calls.some((c: any) => c.notReached),
        false,
      );
    }
  });

test('not-reached declarations do not relabel reached or planned call markers sharing an operation', () => {
  const f = cutFixture('uncut');
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  const summary = journeySummary(index, j, screensFor(index, f.flow));
  const data = {
    summary,
    declaredNotReached: [{ screenId: f.screen, op: 'saveDraft', routeId: f.save, label: 'Save draft' }],
  };
  const reached = streetModel(data, index.byId)
    .screens.find((s: any) => s.id === f.screen)!
    .calls.find((c: any) => c.nodeId === f.save);
  assert.equal(reached.evidence, 'spec-backed');
  assert.equal(reached.notReached, undefined);
  for (const segment of summary.segments)
    for (const marker of segment.markers) if (marker.nodeId === f.save) marker.planned = true;
  const planned = streetModel(data, index.byId)
    .screens.find((s: any) => s.id === f.screen)!
    .calls.find((c: any) => c.nodeId === f.save);
  assert.equal(planned.evidence, 'not built');
  assert.equal(planned.notReached, undefined);
});

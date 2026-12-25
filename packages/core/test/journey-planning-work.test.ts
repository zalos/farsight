import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey } from '../dist/index.js';
import { journeyDiscoveryInspections } from '../dist/journey-plan.js';
import { fairFixture } from './fixtures/fair-walk.ts';

test('forward planning never exceeds 40000 edge inspections across the journey', () => {
  const f = fairFixture(0);
  f.edges.splice(0);
  const hub = f.add('function', 'sharedHub');
  for (let i = 0; i < 5000; i++) f.link(hub, f.add('function', `noise${i}`));
  for (let i = 0; i < 11; i++) {
    const op = `unseenAction${i}`;
    const screen = f.screen(`Screen ${i}`, [op]);
    f.link(f.flow, screen, 'renders');
    f.link(screen, hub);
    f.link(hub, f.route(op), 'http');
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(journeyDiscoveryInspections(j), 40000);
  assert.equal(j.steps.length, 1200);
  assert.equal(j.declaredNotReached?.length, 11);
  assert.ok(j.declaredNotReached?.every((a) => a.reason === 'discovery'));
  assert.equal(j.truncated, true);
  assert.ok(
    j.cutPoints.filter((c) => c.reason !== 'repeat').every((c) => c.reason === 'steps' && c.screenId && !c.actionId),
  );
});

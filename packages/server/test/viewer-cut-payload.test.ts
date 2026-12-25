import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeySummary, screensFor, journeyCutWarning } from '@farsight/core';
import { journeyCutPayload } from '../dist/journey-payload.js';
import { cutFixture, cutWarningFixture } from '../../core/test/fixtures/journey-cut.ts';

function payload(kind: Parameters<typeof cutFixture>[0] | Parameters<typeof cutWarningFixture>[0], details = false) {
  const f = ['render-clear', 'depth-clear', 'cap-clear', 'punctuation'].includes(kind)
    ? cutWarningFixture(kind as Parameters<typeof cutWarningFixture>[0])
    : cutFixture(kind as Parameters<typeof cutFixture>[0]);
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  const summary = journeySummary(index, j, screensFor(index, f.flow));
  return { f, index, j, summary, body: journeyCutPayload(j, summary, details, index) as any };
}

test('summary-only viewer data carries the same screen warning as the tour and counts the declared actions not reached', () => {
  const { f, index, j, body } = payload('render');
  assert.ok(j.declaredNotReached?.length, 'the real walk left declared actions not reached');
  assert.equal(body.cutPoints, undefined, 'the warning does not depend on the bounded detail preview');
  const row = body.summary.walkCuts?.find((r: any) => r.screenId === f.screen);
  assert.ok(row, 'screen warnings are served even when steps and cuts were not requested');
  assert.deepEqual(row.warning, journeyCutWarning(index, j, f.screen));
  assert.equal(
    row.declared.n,
    new Set(j.declaredNotReached.filter((r) => r.screenId === f.screen).map((r) => r.op)).size,
  );
  assert.equal(
    row.declared.breakdown.reduce((n: number, part: any) => n + part.n, 0),
    row.declared.n,
  );
  assert.equal(row.declared.scope, 'journey.scopeHere');
});

for (const kind of ['uncut', 'repeat', 'render-clear', 'depth-clear'] as const) {
  test(`viewer data adds no warning for ${kind}`, () => {
    const { body } = payload(kind);
    assert.equal(body.summary.walkCuts, undefined);
  });
}

test('a visit-limit warning is carried even when all declared actions were reached', () => {
  const { body } = payload('cap-clear');
  assert.ok(body.summary.walkCuts?.length);
  assert.ok(body.summary.walkCuts.some((r: any) => r.declared.n === 0));
  assert.match(body.summary.walkCuts.map((r: any) => r.warning.text).join('\n'), /limit/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coverageFor,
  stepCoverage,
  readiness,
  STRINGS,
  fillFreshness,
  freshnessVars,
  countedProblems,
  testsMatrixRows,
  testsSurface,
  evidenceText,
  evidenceFacts,
  tourOf,
  tourLines,
  readinessCsvRows,
  readinessLines,
} from '../dist/index.js';
import { evidenceFixture, FLOW } from './fixtures/evidence-freshness.ts';

test('an older coverage run earns no current seen claim on the journey or its cell', () => {
  const { index, page } = evidenceFixture('changed');
  const journey = coverageFor(index, [FLOW, page], { kind: 'flow', flowId: FLOW, label: 'Place an order' });
  const cell = stepCoverage(index, page)!;
  for (const facts of [journey, cell]) {
    const word = STRINGS[facts.verdict.word.key]!;
    for (const register of ['hud', 'professional'] as const) {
      assert.equal(word[register], 'seen by a coverage run');
      assert.match(
        evidenceText(facts.verdict.word, register),
        /seen by a coverage run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/,
      );
      assert.doesNotMatch(word[register], /stale/);
      assert.ok(word.define);
    }
    assert.equal(facts.freshness!.state, 'stale');
    assert.match(
      fillFreshness(STRINGS[facts.freshness!.key]!.professional, freshnessVars(facts.freshness!)),
      /ran on commit aaaaaaa.*code is at commit ccccccc/,
    );
  }
});

test('readiness holds when all its evidence predates the code, including run-level coverage', () => {
  for (const runLevel of [true, false]) {
    const { index, tree } = evidenceFixture('changed', runLevel);
    const brief = readiness(index, tree, 'orders')!;
    assert.equal(brief.rows[0]!.ship, false);
    assert.ok(brief.rows[0]!.hold.includes('pastEvidence'));
    assert.equal(brief.rows[0]!.lastRun, '2026-12-01T00:00:00Z');
    assert.equal(brief.counted.hold.n, 1);
    assert.deepEqual(countedProblems(brief.counted.hold), []);
    assert.equal(brief.rows[0]!.commitsSince, null);
  }
});

test('the frozen matrix keeps its legacy enum and adds the current evidence label', () => {
  const { index } = evidenceFixture('changed');
  const row = testsMatrixRows(index, testsSurface(index, null))[0]!;
  assert.equal(row.evidence_word, 'seen by a coverage run · stale');
  assert.match(
    row.evidence_label!,
    /seen by a coverage run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/,
  );
});

test('unchanged code keeps its seen word and ships; a report without a digest never says stale', () => {
  for (const freshness of ['unchanged', 'unknown'] as const) {
    const { index, tree, page } = evidenceFixture(freshness);
    const cell = stepCoverage(index, page)!;
    assert.equal(STRINGS[cell.verdict.word.key]!.professional, 'seen by a coverage run');
    assert.equal(readiness(index, tree, 'orders')!.rows[0]!.ship, true);
    assert.equal(cell.freshness!.state, freshness === 'unknown' ? 'no-digest' : 'current');
    if (freshness === 'unknown') assert.match(STRINGS[cell.freshness!.key]!.professional, /no source digest/);
  }
});

test('the tour and readiness export carry the same joined label', () => {
  const { index, tree } = evidenceFixture('changed');
  const label = /seen by a coverage run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/;
  assert.match(tourLines(tourOf(index, FLOW)!).join('\n'), label);
  assert.match(
    JSON.stringify(readinessCsvRows(readiness(index, tree, 'orders')!, (k) => STRINGS[k]?.professional ?? k)),
    label,
  );
});

test('current seen counts exclude older cases while the evidence-class partition still sums', () => {
  const { index, page } = evidenceFixture('changed', false);
  const facts = coverageFor(index, [page], { kind: 'node', nodeId: page, label: 'Orders' });
  const count = facts.counted.e2e;
  assert.equal(count.breakdown!.find((p) => p.key === 'count.part.observed')!.n, 0);
  assert.equal(count.breakdown!.find((p) => p.key === 'count.part.observedPast')!.n, 1);
  assert.deepEqual(countedProblems(count), []);
  assert.equal(facts.counts.tests.observed, 1, 'the historical observed fact is retained');
});

test('a role or gate folding refs retains both sides without receiving the index again', () => {
  const { index, page } = evidenceFixture('changed', false);
  const facts = stepCoverage(index, page)!;
  const folded = evidenceFacts(facts.tests, 'count.scope.gate', 'fixture');
  assert.match(evidenceText(folded.verdict.word), /ran on commit aaaaaaa.*code is at commit ccccccc/);
});

test('a green run outside the readable history prints not indexed, never a dash or a false history absence', () => {
  const { index, tree } = evidenceFixture('changed', false);
  const brief = readiness(index, tree, 'orders', { commitsSince: () => null })!;
  assert.match(readinessLines(brief).join('\n'), /commits since green not indexed/);
});

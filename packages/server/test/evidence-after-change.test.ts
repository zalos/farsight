import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepCoverage, STRINGS, evidenceText, readiness } from '@farsight/core';
import { evidenceFixture } from '../../core/test/fixtures/evidence-freshness.ts';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { testEvidenceHtml } = await import('../public/app/lib/test-chip.js');
await import('../public/app/lib/journey-draw.js');
const { tipContentFor } = await import('../public/app/lib/tooltip.js');
const { scopedCaseHtml } = await import('../public/app/surfaces/tests.js');
const { caseRow } = await import('../public/app/surfaces/map-property.js');
const { rowHtml } = await import('../public/app/surfaces/readiness.js');

test('the viewer chip prints core’s entire historical label with the stale status and both commits in its tip', () => {
  const { index, page } = evidenceFixture('changed');
  const facts = stepCoverage(index, page)!;
  S.STRINGS = STRINGS;
  for (const register of ['hud', 'professional']) {
    S.register = register;
    const html = testEvidenceHtml(facts);
    assert.match(html, /class="tc-ev ev stale/);
    assert.ok(html.includes(evidenceText(facts.verdict.word, register as 'hud' | 'professional')));
    assert.match(html, /ran on commit aaaaaaa.*code is at commit ccccccc/);
    assert.match(html, /aaaaaaa/);
    assert.match(html, /ccccccc/);
    const tip = tipContentFor({
      dataset: {
        tipId: 'jrnEvidence',
        tipArgs: JSON.stringify({
          ev: facts.verdict.word,
          fresh: facts.freshness,
          obs: facts.observation,
          verdict: facts.verdict,
        }),
      },
    })!;
    assert.equal(
      (tip.content.match(/ran on commit aaaaaaa/g) ?? []).length,
      1,
      'the one freshness sentence appears once in the tip',
    );
  }
  const current = evidenceFixture('unchanged');
  const html = testEvidenceHtml(stepCoverage(current.index, current.page));
  assert.doesNotMatch(html, /tc-ev ev stale|ran on commit aaaaaaa/);
});

test('both case lists keep the joined historical label and stale styling', () => {
  S.STRINGS = STRINGS;
  const { index, page } = evidenceFixture('changed', false);
  const ref = stepCoverage(index, page)!.tests[0]!;
  for (const render of [scopedCaseHtml, caseRow]) {
    const html = render(ref);
    assert.match(html, /verified by a run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/);
    assert.doesNotMatch(html, /class="st passed/);
  }
});

test('readiness says not indexed when a recorded green run has an unread comparison range', () => {
  S.STRINGS = STRINGS;
  const { index, tree } = evidenceFixture('changed', false);
  const row = readiness(index, tree, 'orders', { commitsSince: () => null })!.rows[0]!;
  assert.match(rowHtml(row), />not indexed<\/span>/);
  assert.doesNotMatch(rowHtml(row), />history not read<\/span>/);
});

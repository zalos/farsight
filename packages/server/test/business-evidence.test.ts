import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, stepCoverage } from '@farsight/core';
import { evidenceFixture } from '../../core/test/fixtures/evidence-freshness.ts';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { testChipHtml } = await import('../public/app/lib/test-chip.js');
const { jrnTestsFootHtml, jrnFoldFacts } = await import('../public/app/lib/journey-draw.js');
const { testsHtml } = await import('../public/app/surfaces/map-property.js');
const { tipContentFor } = await import('../public/app/lib/tooltip.js');
const { testedCell } = await import('../public/app/surfaces/portfolio.js');
const { proofHtml } = await import('../public/app/surfaces/roles.js');
const { testTitle } = await import('../public/app/strings.js');
S.STRINGS = STRINGS;
const text = (html: string) => html.replace(/<[^>]+>/g, '');

test('business chips and screen proof omit counts and case names while preserving a known failure', () => {
  const f = evidenceFixture('unchanged', false);
  f.index.byId.get('shop::test::orders')!.test!.run!.status = 'failed';
  const facts = stepCoverage(f.index, f.page)!;
  S.JOURNEY = { summary: { coverage: { journey: facts } } };
  const renderers = [
    () => testChipHtml(facts),
    () => jrnTestsFootHtml(jrnFoldFacts(facts), { cases: { seg: 0 } }),
    () => testsHtml({ tabs: { tests: { facts, cases: facts.tests, reports: [], unreached: [] } } }),
  ];
  for (const render of renderers) {
    browser.document.body.className = 'lens-business';
    const html = render();
    assert.doesNotMatch(text(html), /\d+ (?:test|case)|places an order/);
    assert.match(text(html), /failed/);
    assert.doesNotMatch(html, /data-run-part|class="cnt-n|class="tc-n|data-map-card="test"/);
    browser.document.body.className = 'lens-hybrid';
    assert.match(text(render()), /1 test case/);
  }
});

test('business evidence tips keep the verdict but leave case and report totals to hybrid', () => {
  const { index, page } = evidenceFixture('unchanged', false);
  const facts = stepCoverage(index, page)!;
  const el = {
    dataset: {
      tipId: 'jrnEvidence',
      tipArgs: JSON.stringify({
        ev: facts.verdict.word,
        obs: facts.observation,
        verdict: facts.verdict,
        fresh: facts.freshness,
      }),
    },
  };
  browser.document.body.className = 'lens-business';
  const business = text(tipContentFor(el)!.content);
  assert.doesNotMatch(business, /\b1\b.*(?:test|case|report)|places an order/);
  assert.match(business, /passed/);
  browser.document.body.className = 'lens-hybrid';
  assert.match(text(tipContentFor(el)!.content), /1/);
});

test('Portfolio and role proof use the core status in business, retaining technical names and counts elsewhere', () => {
  const { index, page } = evidenceFixture('unchanged', false);
  const node = index.byId.get('shop::test::orders')!;
  node.name = 'Given %s, a reviewer checks %i';
  node.test!.run!.status = 'failed';
  const facts = stepCoverage(index, page)!;
  for (const render of [
    () => testedCell({ coverage: facts }),
    () => proofHtml({ tests: facts.tests, verdict: facts.verdict }),
  ]) {
    browser.document.body.className = 'lens-business';
    assert.match(text(render()), /failed/);
    assert.doesNotMatch(text(render()), /Given|%[si]|\d+ (?:test|case)/);
    browser.document.body.className = 'lens-hybrid';
    assert.match(text(render()), /Given …, a reviewer checks …|1 e2e/);
  }
  assert.equal(testTitle('ordinary title at 100%'), 'ordinary title at 100%');
  assert.equal(testTitle(''), STRINGS['tests.case.unnamed'].professional);
  assert.equal(testTitle('100%%: %s %i'), '100%%: … …');
  assert.equal(testTitle('%s %i'), '… …');
  assert.equal(testChipHtml({ ...facts, notBuilt: true }).includes('verified by a run'), false);
  browser.document.body.className = 'lens-business';
  assert.doesNotMatch(text(testChipHtml({ ...facts, notBuilt: true })), /1 test|failed|verified/);
  assert.equal(testChipHtml(facts, { word: false }), '', 'shared-evidence caller owns its business word');
});

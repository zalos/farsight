import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, stepCoverage, impactOf, buildIndex, setFreshnessMeta } from '@farsight/core';
import { evidenceFixture, HEAD } from '../../core/test/fixtures/evidence-freshness.ts';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { testEvidenceHtml } = await import('../public/app/lib/test-chip.js');
const { jrnTestsFootHtml, jrnFoldFacts } = await import('../public/app/lib/journey-draw.js');
const { caseRow, testsHtml: propertyTestsHtml } = await import('../public/app/surfaces/map-property.js');
const affected = await import('../public/app/surfaces/map-affected.js');
const { scopedCaseHtml } = await import('../public/app/surfaces/tests.js');
const { tipContentFor } = await import('../public/app/lib/tooltip.js');
S.STRINGS = STRINGS;
const text = (html: string) => html.replace(/<[^>]+>/g, '');

test('business chip and case labels use core’s business freshness, without commit hashes', () => {
  const { index, page } = evidenceFixture('changed', false);
  const facts = stepCoverage(index, page)!;
  for (const render of [
    () => testEvidenceHtml(facts),
    () => caseRow(facts.tests[0]),
    () => scopedCaseHtml(facts.tests[0]),
  ]) {
    browser.document.body.className = 'lens-business';
    const business = text(render());
    assert.doesNotMatch(business, /aaaaaaa|ccccccc|commit/i);
    assert.match(business, /Out of date/);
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
    assert.doesNotMatch(text(tip.content), /aaaaaaa|ccccccc/);
    assert.equal((text(tip.content).match(/Out of date/g) ?? []).length, 1);
    browser.document.body.className = 'lens-hybrid';
    assert.match(text(render()), /ran on commit aaaaaaa.*code is at commit ccccccc/);
  }
});

test('both business evidence sentences carry the freshness comparison', () => {
  browser.document.body.className = 'lens-business';
  const { index, page } = evidenceFixture('changed');
  const facts = stepCoverage(index, page)!;
  S.JOURNEY = { summary: { coverage: { journey: facts } } };
  const pm = { tabs: { tests: { facts, cases: [], reports: [], unreached: [] } } };
  for (const html of [jrnTestsFootHtml(jrnFoldFacts(facts), {}), propertyTestsHtml(pm)]) {
    const sentence = html.match(/<div class="line biz">([\s\S]*?)<\/div>/)?.[1] ?? '';
    assert.match(text(sentence), /Out of date/);
    assert.doesNotMatch(text(html), /aaaaaaa|ccccccc/);
  }
});

test('Affected list and test rows preserve the core label carried by impact refs', async () => {
  browser.document.body.className = 'lens-hybrid';
  const f = evidenceFixture('changed');
  const page = f.page,
    helper = 'shop::function::saveOrder';
  const index = buildIndex(
    [...f.index.byId.values(), { id: helper, kind: 'function', name: 'saveOrder', tags: [] }],
    [...f.index.out.values()].flat().concat({ id: 'save', kind: 'calls', from: page, to: helper }),
  );
  setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 2, sourceHash: 'current' } } });
  const report = impactOf(index, helper, { direction: 'upstream', hops: 1, tests: true });
  const impacted = report.hops.flatMap((h) => h.nodes.flatMap((n) => n.tests ?? []));
  assert.ok(
    impacted.some((r) => r.word?.label),
    'the real impact rows retain core’s joined label',
  );
  S.BYID = Object.fromEntries(index.byId);
  S.GRAPH = { meta: { sync: 3 } };
  const previous = browser.fetch;
  browser.fetch = async () => ({
    ok: true,
    json: async () => ({
      ...report,
      reach: { journeys: [], screens: [], calls: [], data: [] },
    }),
  });
  try {
    await affected.setAffected(helper);
    assert.match(affected.affectedListRows()[0].evidence, /ran on commit aaaaaaa.*code is at commit ccccccc/);
    assert.match(text(affected.testsHtml(impacted)), /ran on commit aaaaaaa.*code is at commit ccccccc/);
  } finally {
    affected.resetAffected();
    browser.fetch = previous;
  }
});

test('a report row on the Map property reads its own stale word, with a current control', () => {
  browser.document.body.className = 'lens-hybrid';
  for (const freshness of ['changed', 'unchanged'] as const) {
    const { index, page } = evidenceFixture(freshness);
    const facts = stepCoverage(index, page)!;
    const html = propertyTestsHtml({ tabs: { tests: { facts, cases: [], reports: facts.tests, unreached: [] } } });
    const row = html.match(/<div[^>]+data-map-card="test"[\s\S]*$/)?.[0] ?? html;
    if (freshness === 'changed') assert.match(text(row), /ran on commit aaaaaaa.*code is at commit ccccccc/);
    else assert.doesNotMatch(text(row), /stale —/);
    assert.doesNotMatch(row, /class="st /, 'a coverage report records no verdict');
  }
});

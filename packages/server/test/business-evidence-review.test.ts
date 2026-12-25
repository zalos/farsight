import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, buildIndex, gateCard, stepCoverage, coverageFor, roleTable } from '@farsight/core';
import { evidenceFixture } from '../../core/test/fixtures/evidence-freshness.ts';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-business' } };
const { S } = await import('../public/app/store.js');
const { testChipHtml } = await import('../public/app/lib/test-chip.js');
const { mapTestsChips } = await import('../public/app/lib/map-chips.js');
const { testTitle, verdictText } = await import('../public/app/strings.js');
const { testsHtml } = await import('../public/app/surfaces/map-property.js');
const { gateCardHtml } = await import('../public/app/lib/gate-card.js');
const { gateCardModel } = await import('../public/app/lib/gate-card-model.js');
const { jrnTestsFootHtml, jrnFoldFacts } = await import('../public/app/lib/journey-draw.js');
const { jrnInspTestsHtml } = await import('../public/app/surfaces/journey-drill.js');
const { dtlHeadHtml } = await import('../public/app/surfaces/tests.js');
const { proofHtml } = await import('../public/app/surfaces/roles.js');
S.STRINGS = STRINGS;
const text = (html: string) => html.replace(/<[^>]+>/g, '');

test('the business chip retains a failed non-earning case and leaves its numeric part to hybrid', () => {
  const f = evidenceFixture('unchanged', false);
  const nodes = [...f.index.byId.values()];
  const named = nodes.find((n) => n.test)!;
  nodes.push({
    ...named,
    id: 'shop::test::failed',
    name: 'rejects an order',
    test: { ...named.test!, run: { ...named.test!.run!, status: 'failed' } },
  });
  const edges = [...f.index.out.values()]
    .flat()
    .map((e) => (e.kind === 'covers' ? { ...e, meta: { evidence: 'declared' } } : e));
  edges.push({ id: 'failed', kind: 'covers', from: 'shop::test::failed', to: f.page, meta: { evidence: 'declared' } });
  const facts = stepCoverage(buildIndex(nodes, edges), f.page)!;
  assert.equal(facts.verdict.status, 'passed');
  browser.document.body.className = 'lens-business';
  assert.equal(text(testChipHtml(facts)), 'passed, by its own declaration · other tests over this part alone: failed');
  assert.doesNotMatch(text(testChipHtml(facts)), /1 failed|2 test/);
  browser.document.body.className = 'lens-hybrid';
  assert.match(text(testChipHtml(facts)), /1 failed/);
});

test('client business results name the scope and retain failed and flaky without skips', () => {
  const f = evidenceFixture('unchanged', false);
  const v = stepCoverage(f.index, f.page)!.verdict;
  browser.document.body.className = 'lens-business';
  assert.equal(
    verdictText({ ...v, failed: 1, flaky: 1, skipped: 4, scopeWord: 'count.over.screen' }),
    'verified by a run · passed · other tests over this screen: failed · flaky',
  );
  assert.equal(verdictText({ ...v, skipped: 4 }), 'verified by a run · passed');
});

test('ordinary client titles stay exact and real named/width parameters have a display fallback', () => {
  for (const name of [
    'declared in .farsight/settings.json',
    'a leading :param',
    '  ordinary  title , exact  ',
    '50%discount',
    '100%%',
  ])
    assert.equal(testTitle(name), name);
  assert.equal(testTitle('Given $name, row %05d then %s and %i'), 'Given …, row … then … and …');
});

test('zero-case business chips and unreached screens retain absence words, including not-built screens', () => {
  const f = evidenceFixture('unchanged', false);
  const index = buildIndex(
    [...f.index.byId.values()],
    [...f.index.out.values()].flat().filter((e) => e.kind !== 'covers'),
  );
  const empty = coverageFor(index, [f.page], { kind: 'node', nodeId: f.page, label: 'Orders' });
  browser.document.body.className = 'lens-business';
  assert.ok(text(mapTestsChips(empty.counted.tests, empty)).trim());
  assert.doesNotMatch(text(mapTestsChips(empty.counted.tests, empty)), /0 tests?|0 cases?/);
  const reached = stepCoverage(f.index, f.page)!;
  const unreached = [{ id: 'shop::page::later', name: 'Later orders', notBuilt: true }];
  for (const facts of [reached, { ...reached, notBuilt: true }, empty]) {
    const html = testsHtml({ tabs: { tests: { facts, cases: [], reports: [], unreached } } });
    assert.match(text(html), /no test is known to reach: Later orders \(not built\)/i);
  }
});

test('the gate card keeps business proof without case names and preserves a hybrid case title', () => {
  const f = evidenceFixture('unchanged', false);
  const nodes = [...f.index.byId.values()];
  const named = nodes.find((n) => n.test)!;
  named.name = 'Given %s, a reviewer approves %05d';
  const guard = 'shop::auth.ts::requireRole',
    route = 'shop::route::POST /orders/approve';
  nodes.push(
    { id: guard, kind: 'guard', name: 'requireRole: reviewer access', tags: ['auth'] },
    {
      id: route,
      kind: 'route',
      name: 'POST /orders/approve',
      tags: [],
      facets: { business: { label: 'Approve an order' } },
    },
  );
  const edges = [...f.index.out.values()]
    .flat()
    .concat(
      { id: 'role', kind: 'guards', from: guard, to: route, meta: { requires: 'reviewer' } },
      { id: 'request', kind: 'http', from: f.page, to: route },
      { id: 'test-gate', kind: 'covers', from: named.id, to: guard, meta: { evidence: 'observed' } },
      { id: 'test-route', kind: 'covers', from: named.id, to: route, meta: { evidence: 'observed' } },
    );
  const index = buildIndex(nodes, edges);
  S.BYID = Object.fromEntries(index.byId);
  S.GRAPH = { nodes, edges, meta: {} };
  const ctx = { byId: S.BYID, edgesOf: (id: string) => [...(index.out.get(id) ?? []), ...(index.in.get(id) ?? [])] };
  const answer = { ...gateCard(index, guard)!, roles: roleTable(index, { guard }) };
  browser.document.body.className = 'lens-business';
  const business = text(gateCardHtml(gateCardModel(guard, ctx, { answer, lens: 'business', here: [route] })));
  assert.match(business, /verified by a run.*passed/);
  assert.doesNotMatch(business, /Given|%s|%05d|2026-12-01/);
  browser.document.body.className = 'lens-hybrid';
  const hybrid = text(gateCardHtml(gateCardModel(guard, ctx, { answer, lens: 'hybrid', here: [route] })));
  assert.match(hybrid, /Given …, a reviewer approves …/);
  assert.doesNotMatch(hybrid, /%s|%05d/);
});

test('drill proof hides counts and case rows but keeps the narrow absence beside a wider action proof', () => {
  const f = evidenceFixture('unchanged', false);
  const facts = stepCoverage(f.index, f.page)!;
  const emptyIndex = buildIndex(
    [...f.index.byId.values()],
    [...f.index.out.values()].flat().filter((e) => e.kind !== 'covers'),
  );
  const empty = coverageFor(emptyIndex, [f.page], { kind: 'node', nodeId: f.page, label: 'Orders' });
  S.JOURNEY = { steps: [{ coverage: facts }], summary: { coverage: { journey: facts }, segments: [] } };
  browser.document.body.className = 'lens-business';
  const proof = text(jrnInspTestsHtml(0));
  assert.match(proof, /verified by a run/);
  assert.doesNotMatch(proof, /places an order|\d+ (?:tests?|cases?)/);
  const wider = text(jrnTestsFootHtml(jrnFoldFacts(empty), { wider: jrnFoldFacts(facts) }));
  assert.match(wider, /no test is known to reach/i);
  assert.match(wider, /The action containing this part: verified by a run/);
  assert.doesNotMatch(wider, /\d+ (?:tests?|cases?)/);
});

test('case-detail headings mark real parameters and empty role proof retains its absence phrase', () => {
  browser.document.body.className = 'lens-hybrid';
  const data = {
    id: 'shop::test::case',
    name: 'Given $name, row %05d',
    test: { level: 'unit', runner: 'vitest', suite: [], runs: [] },
    loc: {},
  };
  assert.match(text(dtlHeadHtml(data)), /Given …, row …/);
  assert.match(text(dtlHeadHtml({ ...data, name: 'declared in .farsight/settings.json' })), /declared in \.farsight/);
  browser.document.body.className = 'lens-business';
  const f = evidenceFixture('unchanged', false);
  const idx = buildIndex(
    [...f.index.byId.values()],
    [...f.index.out.values()].flat().filter((e) => e.kind !== 'covers'),
  );
  const empty = coverageFor(idx, [f.page], { kind: 'node', nodeId: f.page, label: 'Orders' });
  assert.match(text(proofHtml({ tests: [], verdict: empty.verdict })), /no test is known to reach it/);
});

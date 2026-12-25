import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndex,
  stepCoverage,
  verdictText,
  testTitle,
  roleTable,
  roleTableLines,
  rolesCsv,
  tourOf,
  tourLines,
  storylineDiff,
  storylineDiffDocument,
} from '../dist/index.js';
import { evidenceFixture, FLOW } from './fixtures/evidence-freshness.ts';
import { compareFixture } from './fixtures/storyline-compare.ts';

export function mixedFixture(staticOnly = false) {
  const f = evidenceFixture('unchanged', false);
  const nodes = [...f.index.byId.values()];
  const named = nodes.find((n) => n.test)!;
  const failed = {
    ...named,
    id: 'shop::test::failed',
    name: 'refuses a locked order',
    test: { ...named.test!, run: { ...named.test!.run!, status: 'failed' as const } },
  };
  nodes.push(failed);
  const edges = [...f.index.out.values()]
    .flat()
    .map((e) => (e.kind === 'covers' ? { ...e, meta: { evidence: 'declared' } } : e));
  if (staticOnly) {
    nodes.splice(nodes.indexOf(named), 1);
    for (let i = edges.length - 1; i >= 0; i--) if (edges[i]!.from === named.id) edges.splice(i, 1);
  }
  edges.push({
    id: 'failed',
    kind: 'covers',
    from: failed.id,
    to: f.page,
    meta: { evidence: staticOnly ? 'static' : 'declared' },
  });
  return { ...f, index: buildIndex(nodes, edges) };
}

test('business proof retains a failed covering case even when it did not earn the evidence word', () => {
  for (const staticOnly of [false, true]) {
    const f = mixedFixture(staticOnly);
    const v = stepCoverage(f.index, f.page)!.verdict;
    assert.equal(v.failed, 1);
    assert.equal(v.status, staticOnly ? undefined : 'passed');
    const before = JSON.stringify(v);
    assert.equal(
      verdictText(v, 'professional', true),
      staticOnly
        ? 'reached by tests · other tests over this part alone: failed'
        : 'passed, by its own declaration · other tests over this part alone: failed',
    );
    assert.match(tourLines(tourOf(f.index, FLOW)!, { business: true }).join('\n'), /failed/);
    assert.equal(JSON.stringify(v), before, 'display does not change the core verdict');
    assert.doesNotMatch(
      verdictText(v),
      /failed/,
      'technical word remains the same; its numbered run parts are printed by the caller',
    );
  }
});

test('other business results name their scope, order failed before flaky, and omit skips', () => {
  const f = mixedFixture();
  const v = stepCoverage(f.index, f.page)!.verdict;
  const both = { ...v, scopeWord: 'count.over.screen', flaky: 1, skipped: 4 };
  assert.equal(
    verdictText(both, 'professional', true),
    'passed, by its own declaration · other tests over this screen: failed · flaky',
  );
  assert.equal(verdictText({ ...both, failed: 0, flaky: 0 }, 'professional', true), 'passed, by its own declaration');
  assert.equal(verdictText(both), verdictText(v), 'hybrid wording is unchanged');
});

test('ordinary titles retain every space and punctuation; only real unresolved tokens are replaced', () => {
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

function rolesFixture(withTest: boolean) {
  const f = evidenceFixture('unchanged', false);
  const nodes = [...f.index.byId.values()];
  const named = nodes.find((n) => n.test)!;
  named.name = 'Given %s, row %05d';
  const route = 'shop::route::POST /orders/approve',
    guard = 'shop::auth.ts::requireRole';
  nodes.push(
    { id: route, name: 'POST /orders/approve', kind: 'route', tags: [] },
    { id: guard, name: 'requireRole: reviewer access', kind: 'guard', tags: [] },
  );
  const edges = [...f.index.out.values()]
    .flat()
    .concat({ id: 'role', kind: 'guards', from: guard, to: route, meta: { requires: 'reviewer' } });
  if (withTest) edges.push({ id: 'proof', kind: 'covers', from: named.id, to: route, meta: { evidence: 'observed' } });
  return roleTable(buildIndex(nodes, edges));
}

test('role exports retain stored titles and an empty role proof keeps its existing absence words', () => {
  assert.match(rolesCsv(rolesFixture(true)), /Given %s, row %05d/);
  const text = roleTableLines(rolesFixture(false), { business: true }).join('\n');
  assert.match(text, /no test is known to reach it/);
  assert.doesNotMatch(text, /none indexed/);
});

test('business storyline evidence omits run counts and retains a newly known failure', () => {
  const side = (sync: number, failed: boolean) => {
    const s = compareFixture('uncut', sync);
    const nodes = [...s.index.byId.values()];
    const edges = [...s.index.out.values()].flat();
    const page = nodes.find((n) => n.kind === 'page')!.id;
    for (const [id, status] of [['pass', 'passed'], ...(failed ? [['fail', 'failed']] : [])]) {
      const testId = `app::test::${id}`;
      nodes.push({
        id: testId,
        kind: 'test',
        name: `${id} case`,
        tags: [],
        test: {
          level: 'e2e',
          runner: 'playwright',
          file: 'orders.spec.ts',
          suite: [],
          run: { id: 'run', at: '2026-12-01T00:00:00Z', status: status as 'passed' | 'failed', freshness: 'unchanged' },
        },
      });
      edges.push({ id: `covers-${id}`, kind: 'covers', from: testId, to: page, meta: { evidence: 'declared' } });
    }
    return { ...s, index: buildIndex(nodes, edges) };
  };
  const delta = storylineDiffDocument(storylineDiff(side(1, false), side(2, true), 'drafts')!).changes.find(
    (d) => d.delta?.kind === 'verdict',
  )?.delta;
  assert.ok(delta);
  assert.match(delta.text, /1 failed/);
  assert.match(delta.biz, /failed/);
  assert.doesNotMatch(delta.biz, /\d+ failed|\d+ skipped/);
});

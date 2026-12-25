import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, impactOf, affectedReach, STRINGS } from '@farsight/core';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { impactBodyHtml, impactBizHtml } = await import('../public/app/impact.js');
const { displayEdges } = await import('../public/app/lib/graph-render.js');
const { setAffected, affectedListHtml, affectedTabHtml, resetAffected } =
  await import('../public/app/surfaces/map-affected.js');

test('review 3: the shipped impact, Map affected and code-map consumers name references without drawing call reach', async () => {
  const nodes = ['registry', 'save', 'entry'].map((name) => ({
    id: `orders::${name}`,
    name,
    kind: 'function' as const,
    tags: [],
    loc: { repo: 'orders', path: `${name}.ts`, line: 1 },
  }));
  const edges = [
    { id: 'ref', kind: 'references' as const, from: nodes[0]!.id, to: nodes[1]!.id, meta: { line: 4 } },
    { id: 'call', kind: 'calls' as const, from: nodes[2]!.id, to: nodes[0]!.id },
  ];
  const index = buildIndex(nodes, edges),
    report = impactOf(index, nodes[1]!.id);
  const payload = { ...report, reach: affectedReach(index, report) };
  S.STRINGS = STRINGS;
  S.register = 'professional';
  S.BYID = Object.fromEntries(nodes.map((n) => [n.id, n]));
  S.GRAPH = { nodes, edges, meta: { sync: 1 } };
  const oldFetch = browser.fetch;
  browser.fetch = async () => ({ ok: true, json: async () => payload });
  try {
    for (const lens of ['hybrid', 'business']) {
      browser.document.body.className = `lens-${lens}`;
      const panel = impactBodyHtml({ state: 'references', report });
      assert.match(panel, /referenced by/);
      assert.match(panel, /registry/i);
      assert.doesNotMatch(panel, /nothing (here|in this graph) uses it/);
      assert.match(impactBizHtml(report), /referenced by/);
    }
    assert.deepEqual(
      displayEdges(new Set(nodes.map((n) => n.id)), {}).map((e: { kind: string }) => e.kind),
      ['calls'],
    );
    await setAffected(nodes[1]!.id);
    for (const html of [affectedListHtml(), affectedTabHtml()]) {
      assert.match(html, /referenced by/);
      assert.match(html, /registry/i);
      assert.doesNotMatch(html, /nothing (here|in this graph) uses it/);
    }
  } finally {
    browser.fetch = oldFetch;
    resetAffected();
  }
});

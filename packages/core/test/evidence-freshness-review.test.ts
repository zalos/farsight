import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, setFreshnessMeta, stepCoverage, readiness, stateOfPlay, evidenceText } from '../dist/index.js';
import { evidenceFixture, HEAD, FLOW, OLD } from './fixtures/evidence-freshness.ts';
import type { GraphNode, GraphEdge } from '../dist/index.js';

function mixed(declared: 'changed' | 'unchanged', report: 'changed' | 'unchanged') {
  const f = evidenceFixture(declared, false);
  const nodes = [...f.index.byId.values()];
  const edges = [...f.index.out.values()].flat();
  edges.find((e) => e.kind === 'covers')!.meta!.evidence = 'declared';
  const reportId = 'shop::test::coverage';
  nodes.push({
    id: reportId,
    kind: 'test',
    name: 'order coverage',
    tags: ['test'],
    test: {
      level: 'unit',
      runner: 'vitest',
      file: 'coverage/final.json',
      suite: [],
      runLevel: true,
      run: {
        id: 'coverage',
        at: '2026-12-02T00:00:00Z',
        status: 'unknown',
        freshness: report,
        stale: report === 'changed',
        sourceDigest: 'recorded',
        commit: report === 'changed' ? OLD : HEAD,
        ...(report === 'changed' ? { changedBy: 'commit' } : {}),
      },
    },
  });
  edges.push({ id: 'report', kind: 'covers', from: reportId, to: f.page, meta: { evidence: 'observed' } });
  const index = buildIndex(nodes, edges);
  setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 1, sourceHash: 'current' } } });
  return { ...f, index };
}

test('a reached-only case’s older own run neither labels the cell stale nor holds the journey', () => {
  for (const ran of [true, false]) {
    const f = evidenceFixture('changed', false);
    const nodes = [...f.index.byId.values()];
    const testNode = nodes.find((n) => n.test)!;
    testNode.test!.level = 'unit';
    if (!ran) delete testNode.test!.run;
    const edges = [...f.index.out.values()]
      .flat()
      .map((e) => (e.kind === 'covers' ? { ...e, meta: { evidence: 'static' } } : e));
    const index = buildIndex(nodes, edges);
    setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 1, sourceHash: 'current' } } });
    const cell = stepCoverage(index, f.page)!;
    assert.equal(cell.verdict.word.cls, 'reached');
    assert.equal(cell.verdict.word.label, undefined);
    assert.ok(!('label' in cell.tests[0]!.word!));
    assert.doesNotMatch(evidenceText(cell.verdict.word), /stale|ran on commit/);
    assert.equal(readiness(index, f.tree, 'orders')!.rows[0]!.ship, true);
  }
});

test('current observed evidence wins over an older declared pass, and the converse stays current too', () => {
  for (const [declared, report, by] of [
    ['changed', 'unchanged', 'runs'],
    ['unchanged', 'changed', 'declaration'],
  ] as const) {
    const f = mixed(declared, report);
    const cell = stepCoverage(f.index, f.page)!;
    assert.equal(cell.verdict.word.cls, 'observed');
    assert.equal(cell.observedBy, by);
    assert.equal(cell.freshness!.state, 'current');
    assert.equal(readiness(f.index, f.tree, 'orders')!.rows[0]!.ship, true);
  }
  const weaker = mixed('changed', 'unchanged');
  const unit = weaker.index.byId.get('shop::test::coverage')!;
  unit.test!.runLevel = false;
  unit.name = 'checks an order';
  unit.test!.file = 'orders.test.ts';
  weaker.index.out.get(unit.id)!.find((e) => e.kind === 'covers')!.meta!.evidence = 'static';
  assert.equal(
    readiness(weaker.index, weaker.tree, 'orders')!.rows[0]!.ship,
    false,
    'a current static reading cannot mask older observed evidence',
  );
  const older = mixed('changed', 'changed');
  assert.equal(readiness(older.index, older.tree, 'orders')!.rows[0]!.ship, false);
});

test('the observed-case total splits current and earlier facts exactly like its level count', () => {
  const f = evidenceFixture('changed', false);
  const cell = stepCoverage(f.index, f.page)!;
  const parts = cell.counted.observed.breakdown!;
  assert.ok(parts);
  assert.equal(parts.find((p) => p.key === 'count.part.observed')!.n, 0);
  assert.equal(parts.find((p) => p.key === 'count.part.observedPast')!.n, 1);
  assert.equal(
    parts.reduce((n, p) => n + p.n, 0),
    cell.counted.observed.n,
  );
});

test('state-of-play keeps separate run and code comparisons for stale journeys', () => {
  const f = evidenceFixture('changed');
  const nodes: GraphNode[] = [...f.index.byId.values()];
  const edges: GraphEdge[] = [...f.index.out.values()].flat();
  const second = (id: string) => `${id}-second`;
  for (const n of [...nodes])
    nodes.push({
      ...n,
      id: second(n.id),
      name: `${n.name} again`,
      ...(n.loc ? { loc: { ...n.loc, path: `second/${n.loc.path}` } } : {}),
      ...(n.design ? { design: { ...n.design, id: `${n.design.id}-second` } } : {}),
      ...(n.test
        ? { test: { ...n.test, run: { ...n.test.run!, commit: 'b'.repeat(40), at: '2026-12-02T00:00:00Z' } } }
        : {}),
    });
  for (const e of [...edges]) edges.push({ ...e, id: second(e.id), from: second(e.from), to: second(e.to) });
  const index = buildIndex(nodes, edges);
  setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 2, sourceHash: 'current' } } });
  const rows = stateOfPlay(index).validated.byVerdict.filter((r) => r.word.cls === 'stale');
  assert.equal(rows.length, 2);
  assert.equal(
    rows.reduce((n, r) => n + r.journeys.n, 0),
    2,
  );
  assert.ok(rows.some((r) => evidenceText(r.word).includes('commit aaaaaaa')));
  assert.ok(rows.some((r) => evidenceText(r.word).includes('commit bbbbbbb')));
  assert.ok(index.byId.has(FLOW));
});

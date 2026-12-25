import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRINGS, countedProblems } from '@farsight/core';

const globals = globalThis as any;
globals.window = globals;
globals.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
S.STRINGS = STRINGS;
const { laneLayout, laneGeometry } = await import('../public/app/lib/map-lanes-model.js');
const { lanesHtml } = await import('../public/app/surfaces/map-lanes.js');
const fx = JSON.parse(readFileSync(new URL('fixtures/map-lanes.json', import.meta.url), 'utf8'));
type Row = Record<string, any>;

function fixture(record = 'ledger_entries', maxRows = 99, direct = false) {
  const f = structuredClone(fx.invoice);
  let marked = 0;
  for (const answer of Object.values(f.journeys) as Row[]) {
    for (const seg of answer.summary.segments) {
      for (const marker of [...seg.markers]) {
        if (marker.kind !== 'record' || marker.name !== record || marker.op !== 'writes') continue;
        marker.supporting = true;
        marked++;
        if (direct) seg.markers.push({ ...marker, stepOrder: marker.stepOrder + 1000, supporting: undefined });
      }
    }
  }
  assert.ok(marked, 'the fixture marks a real written record');
  const m = laneLayout(f.storyline, fx.designs, fx.tree, new Map(Object.entries(f.journeys)), { maxRows });
  return { input: f, m, store: m.lanes.find((lane: Row) => lane.kind === 'store') };
}

function valid(count: Row) {
  assert.deepEqual(countedProblems(count), []);
  assert.equal(
    count.breakdown.reduce((sum: number, part: Row) => sum + part.n, 0),
    count.n,
  );
}

test('store writes partition supporting records without changing the full total or its write units', () => {
  const { m, store } = fixture();
  const base = laneLayout(fx.invoice.storyline, fx.designs, fx.tree, new Map(Object.entries(fx.invoice.journeys)), {
    maxRows: 99,
  });
  assert.deepEqual(
    m.pills.map(({ supporting: _supporting, ...pill }: Row) => pill),
    base.pills,
  );
  assert.deepEqual(m.arrows, base.arrows);
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts.domain.n, 2);
  assert.equal(store.writeCounts.supporting.n, 1);
  assert.equal(store.writeCounts.domain.n + store.writeCounts.supporting.n, store.count.n);
  for (const c of [store.count, store.writeCounts.domain, store.writeCounts.supporting]) valid(c);
  assert.deepEqual(
    store.count.breakdown.map((p: Row) => [p.key, p.n]),
    [
      ['lanes.part.domainMoves', 2],
      ['lanes.part.domainRecords', 0],
      ['lanes.count.supportingWrites', 1],
    ],
  );
});

test('a supporting record folded out of view remains in the supporting part exactly once', () => {
  const { m, store } = fixture('ledger_entries', 1);
  assert.equal(m.pills.length, 2);
  assert.equal(store.folded.length, 1);
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts.supporting.n, 1);
  assert.equal(store.writeCounts.domain.n, 2);
  assert.deepEqual(store.writeCounts.supporting.breakdown, [
    { key: 'lanes.part.supportingMoves', n: 0 },
    { key: 'lanes.part.supportingRecords', n: 0 },
    { key: 'lanes.part.supportingFolded', n: 1 },
  ]);
  valid(store.writeCounts.supporting);
  valid(store.count);
});

test('supporting lifecycle statuses keep the lane write unit rather than becoming a count of records', () => {
  const { store } = fixture('invoices');
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts.supporting.n, 2);
  assert.equal(store.writeCounts.domain.n, 1);
  assert.deepEqual(store.writeCounts.supporting.breakdown, [
    { key: 'lanes.part.supportingMoves', n: 2 },
    { key: 'lanes.part.supportingRecords', n: 0 },
  ]);
  valid(store.writeCounts.supporting);
  valid(store.count);
});

test('supporting records without a lifecycle have their own breakdown part', () => {
  const { store } = fixture();
  assert.deepEqual(store.writeCounts.supporting.breakdown, [
    { key: 'lanes.part.supportingMoves', n: 0 },
    { key: 'lanes.part.supportingRecords', n: 1 },
  ]);
  valid(store.writeCounts.supporting);
});

test('technical lane geometry keeps the unmarked height and wrap; only a split heading reserves extra room', () => {
  const { m, store } = fixture();
  store.rowCount = 1;
  const unmarked = structuredClone(m);
  delete unmarked.lanes.find((l: Row) => l.id === store.id).writeCounts;
  const original = laneGeometry(unmarked);
  const technical = laneGeometry(m);
  assert.deepEqual(technical, original);
  assert.equal(technical.laneRects.find((r: Row) => r.lane === store.id).h, 66);
  const business = laneGeometry(m, { splitWrites: true });
  assert.equal(business.laneRects.find((r: Row) => r.lane === store.id).h, 100);
  assert.equal(business.size.h - technical.size.h, 34 * business.k);
});

test('a direct occurrence of the same record takes precedence even after a supporting occurrence', () => {
  const { store } = fixture('ledger_entries', 99, true);
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts, undefined);
  assert.deepEqual(
    store.count.breakdown.map((p: Row) => [p.key, p.n]),
    [
      ['lanes.part.statusMoves', 2],
      ['lanes.part.recordsWritten', 1],
    ],
  );
});

test('unmarked lanes retain the old count and do not infer support from record names', () => {
  const f = structuredClone(fx.invoice);
  for (const answer of Object.values(f.journeys) as Row[])
    for (const seg of answer.summary.segments)
      for (const marker of seg.markers) if (marker.name === 'ledger_entries') marker.name = 'sessions';
  const m = laneLayout(f.storyline, fx.designs, fx.tree, new Map(Object.entries(f.journeys)));
  const store = m.lanes.find((lane: Row) => lane.kind === 'store');
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts, undefined);
  assert.deepEqual(
    store.count.breakdown.map((p: Row) => [p.key, p.n]),
    [
      ['lanes.part.statusMoves', 2],
      ['lanes.part.recordsWritten', 1],
    ],
  );
});

test('a later direct write in another stage takes precedence for the same record across the lane', () => {
  const { input: f } = fixture();
  const first = (Object.values(f.journeys)[0] as Row).summary.segments[0];
  const later = (Object.values(f.journeys) as Row[])
    .flatMap((a) => a.summary.segments)
    .find((seg) => seg !== first && seg.markers.some((m: Row) => m.name === 'ledger_entries' && m.op === 'writes'));
  const marker = later.markers.find((m: Row) => m.name === 'ledger_entries' && m.op === 'writes');
  first.markers.push({ ...marker, stepOrder: 7000, under: first.markers[0].stepOrder });
  delete marker.supporting;
  const m = laneLayout(f.storyline, fx.designs, fx.tree, new Map(Object.entries(f.journeys)), { maxRows: 99 });
  const store = m.lanes.find((l: Row) => l.kind === 'store');
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts, undefined);
  valid(store.count);
});

test('a supporting-only lane prints its supporting count without a misleading zero main-write caption', () => {
  const { input: f } = fixture();
  for (const answer of Object.values(f.journeys) as Row[])
    for (const seg of answer.summary.segments)
      for (const marker of seg.markers)
        if (marker.kind === 'record' && marker.op === 'writes') marker.supporting = true;
  const m = laneLayout(f.storyline, fx.designs, fx.tree, new Map(Object.entries(f.journeys)), { maxRows: 99 });
  const store = m.lanes.find((l: Row) => l.kind === 'store');
  assert.equal(store.count.n, 3);
  assert.equal(store.writeCounts.domain.n, 0);
  assert.equal(store.writeCounts.supporting.n, 3);
  for (const c of [store.count, store.writeCounts.domain, store.writeCounts.supporting]) valid(c);
  globals.document.body.className = 'lens-business';
  const html = lanesHtml(m, laneGeometry(m));
  assert.match(html, />3 sign-in or bookkeeping writes</);
  assert.doesNotMatch(html, />0 writes</);
});

test('one journey keeps its own scope on both parts and their summed total', () => {
  const { input: f } = fixture();
  const flow = f.storyline.journeys.find((j: Row) => j.id === 'billing-cycle');
  f.storyline = { ...f.storyline, kind: 'journey', journeys: [flow], branches: [] };
  const m = laneLayout(f.storyline, fx.designs, fx.tree, new Map(Object.entries(f.journeys)), { maxRows: 99 });
  const store = m.lanes.find((l: Row) => l.kind === 'store');
  for (const c of [store.count, store.writeCounts.domain, store.writeCounts.supporting]) {
    assert.equal(c.scope, 'journey.scopeAll');
    valid(c);
  }
});

for (const lens of ['business', 'hybrid', 'code']) {
  test(`${lens} heading prints the marked writes in the proper register with singular and summed details`, () => {
    globals.document.body.className = 'lens-' + lens;
    const { m } = fixture();
    const html = lanesHtml(m, laneGeometry(m));
    if (lens === 'business') {
      assert.match(html, />2 writes<[^]*>1 sign-in or bookkeeping write</);
      assert.doesNotMatch(html, />3 writes</);
    } else {
      assert.match(html, />3 writes</);
      assert.match(html, /sign-in or bookkeeping/);
    }
  });
}

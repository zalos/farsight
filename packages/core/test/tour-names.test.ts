import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, tourOf, tourLines, nodeRef, wordsOf } from '../dist/index.js';
import { tourNamesFixture } from './fixtures/tour-names.ts';

test('tour records use the configured glossary label in data, hand-offs and citations', () => {
  const f = tourNamesFixture(),
    tour = tourOf(f.index, f.flow)!;
  assert.equal(f.table.facets?.business?.label, 'Purchase Request');
  for (const business of [false, true]) {
    const text = tourLines(tour, { business }).join('\n');
    assert.match(text, /the Purchase Request record/);
    assert.match(text, /The Purchase Request becomes [Ss]ent/);
    assert.doesNotMatch(text, /the order record/);
  }
  assert.equal(nodeRef(f.index, f.table.id).words, 'Purchase Request');
});

test('declared external names keep acronyms, capitalized words and product casing in both registers', () => {
  const f = tourNamesFixture(),
    tour = tourOf(f.index, f.flow)!;
  for (const business of [false, true]) {
    const text = tourLines(tour, { business }).join('\n');
    assert.match(text, /It reaches Atlas ERP, WorkCloud Connect\./);
  }
  for (const name of ['Atlas ERP', 'WorkCloud Connect'])
    assert.equal(nodeRef(f.index, `app::external::${name}`).words, name);
});

test('the business register leaves the database engine in technical details', () => {
  const f = tourNamesFixture(),
    tour = tourOf(f.index, f.flow)!;
  assert.match(tourLines(tour).join('\n'), /record in Postgres/);
  assert.doesNotMatch(tourLines(tour, { business: true }).join('\n'), /Postgres/);
});

test('unlabelled records and ordinary function names keep their existing words', () => {
  const f = tourNamesFixture(false),
    tour = tourOf(f.index, f.flow)!;
  assert.match(tourLines(tour).join('\n'), /the order record in Postgres/);
  assert.equal(wordsOf({ id: 'a', kind: 'function', name: 'sendOrder', tags: [] }), 'Send order');
});

test('a glossary label ending in record or records never receives a second record noun', () => {
  for (const label of ['Payout record', 'Payout RECORD', 'Payout records']) {
    const f = tourNamesFixture();
    f.table.facets!.business!.label = label;
    const tour = tourOf(f.index, f.flow)!;
    for (const business of [false, true]) {
      const text = tourLines(tour, { business, cites: false }).join('\n');
      assert.match(text, new RegExp(`It writes the ${label}(?: in Postgres)?\\.`));
      assert.doesNotMatch(text, /records? record\b/i);
      assert.match(text, new RegExp(`The ${label} becomes`));
    }
  }
});

test('a record-labelled cross-screen reference and hand-off retain the noun exactly once', () => {
  const f = tourNamesFixture();
  f.table.facets!.business!.label = 'Payout record';
  const client = f.edges.find((e) => e.from === f.screen && e.kind === 'calls')!.to;
  const page = {
    id: 'app::page::Later',
    name: 'Later desk',
    kind: 'page' as const,
    tags: [],
    design: { id: 'later', status: 'both' as const },
  };
  f.nodes.push(page);
  f.edges.push(
    { id: 'later-page', kind: 'renders', from: f.flow, to: page.id, meta: { line: 20 } },
    { id: 'later-call', kind: 'calls', from: page.id, to: client },
  );
  const tour = tourOf(buildIndex(f.nodes, f.edges), f.flow)!;
  for (const business of [false, true]) {
    const text = tourLines(tour, { business, cites: false }).join('\n');
    assert.match(text, /reads the Payout record that Order desk wrote/);
    assert.doesNotMatch(text, /record record/i);
  }
});

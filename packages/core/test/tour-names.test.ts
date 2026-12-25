import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tourOf, tourLines, nodeRef, wordsOf } from '../dist/index.js';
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

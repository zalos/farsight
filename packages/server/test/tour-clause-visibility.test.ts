import { test } from 'node:test';
import assert from 'node:assert/strict';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-business' } };
const { visibleTourClauses } = await import('../public/app/lib/tour.js');

test('business tours hide technical-only counts and their exclusive references', () => {
  const clauses = [
    { key: 'known', cites: ['external'] },
    {
      key: 'unmatched',
      technicalOnly: true,
      cites: ['unknown'],
      counted: { n: 1, unit: 'tour.count.unmatchedRequests' },
    },
    {
      key: 'supporting',
      cites: ['record'],
      counted: { n: 1, unit: 'tour.count.supportWrites', bizUnit: 'tour.count.supportWrites' },
    },
  ];
  const visible = visibleTourClauses(clauses, true);
  assert.deepEqual(
    visible.map((c) => c.key),
    ['known', 'supporting'],
  );
  assert.deepEqual([...new Set(visible.flatMap((c) => c.cites))], ['external', 'record']);
  assert.deepEqual(visibleTourClauses(clauses, false), clauses);
});

test('decisions and reference chips use the same visible clauses', async () => {
  const { visibleTourReferences } = await import('../public/app/lib/tour.js');
  const stop = {
    clauses: [{ cites: ['known'] }, { technicalOnly: true, cites: ['hidden'] }],
    referenced: ['known', 'hidden'],
  };
  assert.deepEqual(visibleTourReferences(stop, true), ['known']);
  assert.deepEqual(visibleTourReferences(stop, false), ['known', 'hidden']);
});

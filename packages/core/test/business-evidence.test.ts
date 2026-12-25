import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, tourOf, tourLines, roleTable, roleTableLines, ask, askLines } from '../dist/index.js';
import { evidenceFixture, FLOW } from './fixtures/evidence-freshness.ts';

function fixture(status: 'passed' | 'failed' | 'skipped' = 'failed') {
  const f = evidenceFixture('unchanged', false);
  const nodes = [...f.index.byId.values()];
  const caseNode = nodes.find((n) => n.test)!;
  caseNode.name = 'Given %s and %i, access is checked';
  caseNode.test!.run!.status = status;
  const route = 'shop::route::POST /orders/approve';
  const guard = 'shop::auth.ts::requireRole';
  nodes.push(
    {
      id: route,
      name: 'POST /orders/approve',
      kind: 'route',
      tags: [],
      facets: { business: { label: 'Approve an order' } },
    },
    { id: guard, name: 'requireRole: reviewer access', kind: 'guard', tags: [] },
  );
  const edges = [...f.index.out.values()]
    .flat()
    .concat(
      { id: 'approve', kind: 'http', from: f.page, to: route },
      { id: 'role', kind: 'guards', from: guard, to: route, meta: { requires: 'reviewer' } },
      { id: 'proof', kind: 'covers', from: caseNode.id, to: route, meta: { evidence: 'observed' } },
    );
  return { index: buildIndex(nodes, edges), caseNode };
}

test('business tour verdicts retain the core status without test counts or case names', () => {
  for (const status of ['passed', 'failed', 'skipped'] as const) {
    const { index } = fixture(status);
    const tour = tourOf(index, FLOW)!;
    const business = tourLines(tour, { business: true }).join('\n');
    assert.doesNotMatch(business, /Tests:|\d+ (?:test|case)|\d+ skipped|Given %s/);
    assert.match(business, new RegExp(`\\b${status}\\b`));
    assert.match(tourLines(tour).join('\n'), /Tests:.*\d+ test case(?:s)? over this screen/);
  }
});

test('business Ask proof leaves individual cases to hybrid while keeping the verdict status', () => {
  const { index } = fixture();
  const answer = ask(index, 'What proves approve an order?');
  assert.equal(answer.shape, 'proves');
  assert.doesNotMatch(askLines(answer, { business: true }).join('\n'), /Given|%[si]|\d+ (?:tests?|cases?)/);
  assert.match(askLines(answer, { business: true }).join('\n'), /failed/);
  const hybrid = askLines(answer).join('\n');
  assert.match(hybrid, /Given and, access is checked/);
  assert.doesNotMatch(hybrid, /%[si]/);
});

test('business role proof is its core verdict and status; hybrid titles remove unresolved parameters only', () => {
  const { index, caseNode } = fixture();
  const rows = roleTable(index);
  assert.equal(rows.rows.length, 1);
  const business = roleTableLines(rows, { business: true }).join('\n');
  assert.doesNotMatch(business, /Given|%[si]|proven by|more\)/);
  assert.match(business, /failed/);
  const hybrid = roleTableLines(rows).join('\n');
  assert.match(hybrid, /Given and, access is checked/);
  assert.doesNotMatch(hybrid, /%[si]/);
  assert.equal(caseNode.name, 'Given %s and %i, access is checked', 'stored title is unchanged');
  caseNode.name = 'Allows a reviewer at 100%';
  const ordinary = roleTable(buildIndex([...index.byId.values()], [...index.out.values()].flat()));
  assert.match(roleTableLines(ordinary).join('\n'), /Allows a reviewer at 100%/);
});

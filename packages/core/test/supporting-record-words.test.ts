import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, tourOf, tourLines, countedProblems } from '../dist/index.js';
import { supportingWritesFixture } from './fixtures/supporting-writes.ts';

for (const op of ['reads', 'writes'] as const)
  for (const mixed of [false, true])
    test(`business ${op} sentence ${mixed ? 'adds the supporting count to its record' : 'names only the supporting count'}`, () => {
      const f = supportingWritesFixture('gate');
      for (const e of f.edges) if (e.kind === 'writes') e.kind = op;
      const handler = f.nodes.find((n) => n.kind === 'function' && n.name === 'Deactivate')!;
      if (mixed) f.edges.push({ id: 'domain', kind: op, from: handler.id, to: f.orders });
      const tour = tourOf(buildIndex(f.nodes, f.edges), f.flow)!;
      const c = tour.stops.flatMap((s) => s.clauses).find((c) => c.key === 'tour.screen.' + op)!;
      assert.ok(c);
      assert.equal(
        c.biz,
        mixed
          ? `It ${op} the order record, and 1 sign-in or bookkeeping record.`
          : `It ${op} only sign-in or bookkeeping records (1).`,
      );
      assert.equal(c.counted!.n, mixed ? 2 : 1);
      assert.deepEqual(
        c.counted!.breakdown!.map((p) => p.n),
        mixed ? [1, 1] : [0, 1],
      );
      assert.deepEqual(countedProblems(c.counted!), []);
      assert.equal(c.text, mixed ? `It ${op} the session record, the order record.` : `It ${op} the session record.`);
      assert.doesNotMatch(
        tourLines(tour, { business: true }).join('\n'),
        /supporting record|record writes|record reads|own records|on this screen/,
      );
    });

test('a direct action retains its ordinary business write sentence', () => {
  assert.match(supportingWritesFixture('action').biz, /It writes the session record\./);
});

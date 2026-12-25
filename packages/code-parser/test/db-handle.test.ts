import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';

test('database handle helpers do not name tables; data operations keep their table and edges', async () => {
  const root = fileURLToPath(new URL('./fixtures/db-handles/', import.meta.url));
  const { graph } = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  assert.deepEqual(
    graph.nodes.filter((n) => n.kind === 'table').map((n) => n.name),
    ['orders'],
  );
  const reads = graph.edges.filter((e) => e.kind === 'reads');
  const writes = graph.edges.filter((e) => e.kind === 'writes');
  assert.equal(reads.length, 1);
  assert.equal(writes.length, 1);
  assert.equal(reads[0]?.from, 'orders::orders.ts::listOrders');
  assert.equal(writes[0]?.from, 'orders::orders.ts::payOrder');
  for (const edge of [...reads, ...writes]) {
    assert.equal(edge.to, 'orders::table::orders');
    assert.equal(edge.resolution?.technique, 'db-builder');
  }
});

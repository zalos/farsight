import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyLifecycles } from '../dist/index.js';
import { recordFixture } from './fixtures/journey-record.ts';

test('a declared action establishes its moved record even when outbox has more moves', () => {
  const f = recordFixture();
  const rows = journeyLifecycles(f.index, f.walk);
  assert.equal(rows.find((r) => r.nodeId === f.orders.id)?.journeyRecord?.own, true);
  assert.equal(rows.find((r) => r.nodeId === f.orders.id)?.journeyRecord?.via, 'action');
  assert.ok(rows.find((r) => r.nodeId === f.orders.id)?.journeyRecord?.reason);
  assert.equal(rows.find((r) => r.nodeId === f.outbox.id)?.journeyRecord?.own, false);
  assert.equal(
    rows.find((r) => r.nodeId === f.outbox.id)?.onJourney.filter(Boolean).length,
    3,
    'technical evidence remains',
  );
});

test('a sign-in journey with only outbox moves has no own lifecycle', () => {
  const f = recordFixture({ signIn: true }),
    rows = journeyLifecycles(f.index, f.walk);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    rows.filter((r) => r.journeyRecord?.own).map((r) => r.name),
    [],
  );
  assert.equal(rows[0]?.journeyRecord?.own, false);
});

test('a record named by a reached action is a fallback when the flow has generic words', () => {
  const f = recordFixture({ generic: true }),
    rows = journeyLifecycles(f.index, f.walk);
  assert.deepEqual(
    rows.filter((r) => r.journeyRecord?.own).map((r) => r.name),
    ['orders'],
  );
  assert.equal(rows.find((r) => r.nodeId === f.orders.id)?.journeyRecord?.via, 'action');
});

test('a working guard belongs to its declared action; a switched-off writer does not', () => {
  const control = recordFixture();
  assert.ok(journeyLifecycles(control.index, control.walk).some((r) => r.journeyRecord.own));
  const guarded = recordFixture({ guardOnly: true });
  assert.ok(
    journeyLifecycles(guarded.index, guarded.walk).some((r) => r.nodeId === guarded.orders.id && r.journeyRecord.own),
  );
  for (const options of [{ off: true }]) {
    const f = recordFixture(options),
      rows = journeyLifecycles(f.index, f.walk);
    assert.deepEqual(
      rows.filter((r) => r.journeyRecord?.own).map((r) => r.name),
      [],
    );
  }
});

test('a named record that is only read does not borrow an auxiliary record’s moves', () => {
  const f = recordFixture();
  const edges = f.edges.filter((e) => e.to !== f.writer.id);
  edges.push({ id: 'read-orders', kind: 'reads', from: 'orders::function::handle', to: f.orders.id });
  const index = buildIndex(f.nodes, edges),
    rows = journeyLifecycles(index, journey(index, f.flow.id));
  assert.equal(rows.find((r) => r.nodeId === f.orders.id)?.journeyRecord.own, false);
  assert.equal(rows.find((r) => r.nodeId === f.outbox.id)?.onJourney.filter(Boolean).length, 3);
  assert.deepEqual(
    rows.filter((r) => r.journeyRecord.own),
    [],
  );
});

test('a unique declared write does not depend on a matching table name or glossary label', () => {
  const f = recordFixture();
  f.orders.name = 'order_audit';
  let index = buildIndex(f.nodes, f.edges);
  assert.deepEqual(
    journeyLifecycles(index, journey(index, f.flow.id))
      .filter((r) => r.journeyRecord.own)
      .map((r) => r.nodeId),
    [f.orders.id],
  );
  f.orders.facets = { business: { label: 'Orders' } };
  index = buildIndex(f.nodes, f.edges);
  assert.equal(
    journeyLifecycles(index, journey(index, f.flow.id)).find((r) => r.nodeId === f.orders.id)?.journeyRecord.own,
    true,
  );
});

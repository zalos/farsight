import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyLifecycles, type GraphNode, type GraphEdge } from '../dist/index.js';
import { recordFixture } from './fixtures/journey-record.ts';

const rows = (f: ReturnType<typeof recordFixture>) => {
  const index = buildIndex(f.nodes, f.edges);
  return journeyLifecycles(index, journey(index, f.flow.id));
};
const own = (f: ReturnType<typeof recordFixture>) =>
  rows(f)
    .filter((r) => r.journeyRecord.own)
    .map((r) => r.nodeId);
const add = (f: ReturnType<typeof recordFixture>, kind: GraphNode['kind'], name: string) => {
  const n: GraphNode = { id: `orders::${kind}::${name}`, kind, name, tags: [] };
  f.nodes.push(n);
  return n;
};
const link = (
  f: ReturnType<typeof recordFixture>,
  kind: GraphEdge['kind'],
  from: GraphNode,
  to: GraphNode,
  meta = {},
) => f.edges.push({ id: `extra:${f.edges.length}`, kind, from: from.id, to: to.id, meta });
function secondRecord(f: ReturnType<typeof recordFixture>, name: string) {
  const writer = add(f, 'function', `write_${name}`),
    table = add(f, 'table', name);
  table.lifecycle = {
    field: 'status',
    statuses: ['FIRST', 'SECOND', 'THIRD'],
    transitions: ['FIRST', 'SECOND', 'THIRD'].map((to) => ({ to, by: writer.id })),
    provenance: [],
  };
  link(f, 'calls', f.handler, writer);
  link(f, 'writes', writer, table);
  return table;
}

test('incidental shell routes never establish the record of a declared-action journey', () => {
  const f = recordFixture({ signIn: true });
  assert.ok(rows(f).some((r) => r.nodeId === f.outbox.id && r.onJourney.some(Boolean)));
  assert.deepEqual(own(f), []);
  const g = recordFixture();
  g.screen.design!.operations = [];
  assert.deepEqual(own(g), [], 'without a declared action do not infer a record from reached routes');
});

test('a read-only named record cannot suppress the different record a declared action moves', () => {
  const f = recordFixture();
  f.flow.name = 'Pay a contractor';
  f.orders.name = 'payments';
  f.route.name = 'POST /payments';
  const contractors = add(f, 'table', 'contractors');
  contractors.lifecycle = {
    ...structuredClone(f.orders.lifecycle!),
    transitions: [{ to: 'APPROVED', by: 'orders::function::absent' }],
  };
  link(f, 'reads', f.handler, contractors);
  assert.deepEqual(own(f), [f.orders.id]);
});

test('a declared action establishes its record without matching the business or table words', () => {
  const f = recordFixture();
  f.flow.name = 'Register a new vendor account';
  f.route.name = 'POST /enrolments';
  f.orders.name = 'account_profiles';
  assert.deepEqual(own(f), [f.orders.id]);
});

test('a guard that delegates a status write remains part of its declared action', () => {
  const f = recordFixture();
  f.edges = f.edges.filter((e) => !(e.from === f.handler.id && e.to === f.writer.id));
  const guard = add(f, 'guard', 'submitDraft');
  link(f, 'calls', f.handler, guard, { via: 'guard' });
  link(f, 'calls', guard, f.writer);
  assert.deepEqual(own(f), [f.orders.id]);
});

test('two moved records use the journey name only to break a tie, in its written order', () => {
  const f = recordFixture();
  f.orders.name = 'invoices';
  f.flow.name = 'Enter an invoice for a contractor';
  const contractors = secondRecord(f, 'contractors');
  const all = rows(f);
  assert.ok(all.some((r) => r.nodeId === contractors.id && r.onJourney.some(Boolean)));
  assert.deepEqual(own(f), [f.orders.id]);
});

test('a folded shared service is read for the declared action even after earlier incidental visits', () => {
  const f = recordFixture({ generic: true });
  f.edges = f.edges.filter((e) => e.from !== f.auxiliary.id && e.to !== f.auxiliary.id);
  for (const [i, name] of ['warm', 'prepare'].entries()) {
    const route = add(f, 'route', `GET /${name}`);
    link(f, 'http', f.screen, route, { line: 10 + i });
    link(f, 'calls', route, f.handler);
  }
  const index = buildIndex(f.nodes, f.edges),
    walk = journey(index, f.flow.id);
  assert.ok(walk.cutPoints.some((c) => c.reason === 'repeat' && c.nodeId === f.handler.id));
  assert.deepEqual(
    journeyLifecycles(index, walk)
      .filter((r) => r.journeyRecord.own)
      .map((r) => r.nodeId),
    [f.orders.id],
  );
});

test('startup, deferred and queue-consumer writers do not establish a foreground record', () => {
  const control = recordFixture();
  assert.deepEqual(own(control), [control.orders.id]);
  for (const meta of [{ origin: 'setup' }, { deferred: true }]) {
    const f = recordFixture();
    f.edges.find((e) => e.from === f.handler.id && e.to === f.writer.id)!.meta = meta;
    assert.deepEqual(own(f), []);
  }
  const f = recordFixture();
  f.edges = f.edges.filter((e) => !(e.from === f.handler.id && e.to === f.writer.id));
  const queue = add(f, 'queue', 'order-events');
  link(f, 'publishes', f.handler, queue);
  link(f, 'consumes', f.writer, queue);
  assert.deepEqual(own(f), []);
});

test('plural record words and explicit glossary labels break ties among proven writers', () => {
  for (const [record, name] of [
    ['payment_batches', 'Release a payment batch'],
    ['task_processes', 'Run a task process'],
    ['transfer_statuses', 'Change a transfer status'],
  ]) {
    const f = recordFixture();
    f.orders.name = record!;
    f.flow.name = name!;
    f.route.name = 'POST /work';
    secondRecord(f, 'other_records');
    assert.deepEqual(own(f), [f.orders.id]);
  }
  const f = recordFixture();
  f.orders.name = 'database_rows';
  f.flow.name = 'Approve orders';
  f.route.name = 'POST /work';
  secondRecord(f, 'other_records');
  assert.deepEqual(
    new Set(own(f)),
    new Set([f.orders.id, 'orders::table::other_records']),
    'all proven records remain visible when names cannot choose',
  );
  f.orders.facets = { business: { label: 'Orders' } };
  assert.deepEqual(own(f), [f.orders.id]);
});

test('a shorter call path does not hide other proven records in an unnamed tie', () => {
  const f = recordFixture({ generic: true });
  f.route.name = 'POST /work';
  f.orders.name = 'database_rows';
  const other = secondRecord(f, 'other_records');
  const writer = f.nodes.find((n) => n.id === other.lifecycle!.transitions[0]!.by)!;
  f.edges = f.edges.filter((e) => !(e.from === f.handler.id && e.to === writer.id));
  const helper = add(f, 'function', 'delegate');
  link(f, 'calls', f.handler, helper);
  link(f, 'calls', helper, writer);
  assert.deepEqual(new Set(own(f)), new Set([f.orders.id, other.id]));
});

test('an inactive status-write site inside a live writer does not establish the record', () => {
  const f = recordFixture();
  f.orders.lifecycle!.transitions[0]!.line = 80;
  f.edges.find((e) => e.from === f.writer.id && e.to === f.orders.id)!.meta = {
    line: 80,
    inactive: true,
    whenFlag: 'APPROVE',
    whenValue: false,
    whenAt: 'flags.ts:1',
  };
  assert.deepEqual(own(f), []);
});

test('unresolved record ties follow declared actions rather than walk order or move count', () => {
  const f = recordFixture({ generic: true });
  f.orders.name = 'primary_rows';
  f.route.name = 'POST /a';
  f.route.contract!.spec!.operationId = 'firstAction';
  const second = add(f, 'route', 'POST /b');
  second.contract = { status: 'both', spec: { path: 'orders.yaml', operationId: 'secondAction' } };
  const writer = add(f, 'function', 'writeSecondary'),
    table = add(f, 'table', 'secondary_rows');
  table.lifecycle = {
    field: 'status',
    statuses: ['A', 'B', 'C'],
    transitions: ['A', 'B', 'C'].map((to) => ({ to, by: writer.id })),
    provenance: [],
  };
  link(f, 'http', f.screen, second, { line: 1 });
  link(f, 'calls', second, writer);
  link(f, 'writes', writer, table);
  f.screen.design!.operations = ['firstAction', 'secondAction'];
  const all = rows(f),
    selected = all
      .filter((r) => r.journeyRecord.own)
      .sort((a, b) => (a.journeyRecord.order ?? Infinity) - (b.journeyRecord.order ?? Infinity));
  assert.deepEqual(
    selected.map((r) => r.nodeId),
    [f.orders.id, table.id],
  );
});

test('a name shared by tied records is not reported as breaking their tie', () => {
  const f = recordFixture();
  f.route.name = 'POST /work';
  f.route.contract!.spec!.operationId = 'doWork';
  f.screen.design!.operations = ['doWork'];
  f.orders.name = 'first_rows';
  f.orders.facets = { business: { label: 'Orders' } };
  const other = secondRecord(f, 'second_rows');
  other.facets = { business: { label: 'Orders' } };
  const selected = rows(f).filter((r) => r.journeyRecord.own);
  assert.equal(selected.length, 2);
  assert.ok(selected.every((r) => r.journeyRecord.via === 'action'));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDesignToFragment, buildIndex, journey, lifecycleCounts, tourOf } from '../dist/index.js';
import type { GraphNode, GraphEdge, GraphFragment, LifecycleTransition } from '../dist/index.js';

const writerId = 'orders::service.ts::payOrder';
function walk(
  transitions: LifecycleTransition[],
  options: { depth?: number; gate?: boolean; secondAction?: boolean } = {},
) {
  const node = (id: string, kind: GraphNode['kind'], name: string): GraphNode => ({
    id,
    kind,
    name,
    tags: [],
    loc: { repo: 'orders', path: 'service.ts', line: 1 },
  });
  const screen = node('orders::page::/orders', 'page', '/orders');
  const route = node('orders::api.ts::POST /orders/pay', 'route', 'POST /orders/pay');
  const writer = node(
    writerId,
    options.gate ? 'guard' : 'function',
    options.gate ? 'payOrder: operator permission' : 'payOrder',
  );
  if (options.gate) {
    writer.tags = ['action-gate'];
    writer.facets = { business: { label: 'Settle the order' } };
  }
  const table = node('orders::table::orders', 'table', 'orders');
  table.lifecycle = {
    field: 'status',
    statuses: ['DRAFT', 'APPROVED', 'PAID'],
    transitions,
    provenance: [{ kind: 'sql-check', path: 'schema.sql', line: 1 }],
  };
  const nodes = [screen, route, writer, table];
  const edges: GraphEdge[] = [];
  const edge = (kind: GraphEdge['kind'], from: string, to: string) =>
    edges.push({ id: `e${edges.length}`, kind, from, to });
  edge('http', screen.id, route.id);
  let previous = route.id;
  for (let i = 0; i < (options.depth ?? 0); i++) {
    const helper = node(`orders::service.ts::delegate${i}`, 'function', `delegate${i}`);
    nodes.push(helper);
    edge('calls', previous, helper.id);
    previous = helper.id;
  }
  edge('calls', previous, writer.id);
  if (options.secondAction) {
    const direct = node('orders::api.ts::POST /orders/settle', 'route', 'POST /orders/settle');
    nodes.push(direct);
    edge('http', screen.id, direct.id);
    edge('calls', direct.id, writer.id);
  }
  edge('writes', writer.id, table.id);
  const fragment: GraphFragment = { repo: 'orders', nodes, edges, meta: { files: 1, sourceHash: 'fixture' } };
  applyDesignToFragment(
    fragment,
    { screens: [{ id: 'ORDER', route: '/orders' }], flows: [{ id: 'pay', name: 'Pay orders', screens: ['ORDER'] }] },
    { repo: 'orders', path: 'screens.json' },
  );
  const index = buildIndex(fragment.nodes, fragment.edges);
  const flow = 'orders::flow::pay';
  return { index, flow, tour: tourOf(index, flow)! };
}
const transition = (to: string, extra: object = {}): LifecycleTransition => ({
  to,
  by: writerId,
  via: 'update-call',
  line: 8,
  ...extra,
});
const handoffs = (w: ReturnType<typeof walk>) => w.tour.stops.filter((s) => s.kind === 'handoff');

test('the tour uses extracted create/update evidence rather than the status order', () => {
  const update = handoffs(walk([transition('DRAFT', { operation: 'update' })]))[0]!;
  assert.equal(update.move?.creates, undefined);
  assert.ok(!update.clauses.some((c) => c.key === 'tour.handoff.creates'));
  const create = handoffs(walk([transition('APPROVED', { operation: 'create' })]))[0]!;
  assert.equal(create.move?.creates, true);
});

test('one ternary write has one hand-off with two outcomes; separate writes remain separate', () => {
  const grouped = handoffs(
    walk([
      transition('DRAFT', { operation: 'create', writeSite: '10:40', when: 'not owner' }),
      transition('APPROVED', { operation: 'create', writeSite: '10:40', when: 'owner' }),
    ]),
  );
  assert.equal(grouped.length, 1);
  assert.equal((grouped[0]!.move as unknown as { outcomes: unknown[] }).outcomes.length, 2);
  assert.equal(grouped[0]!.move!.creates, true);
  assert.ok(!grouped[0]!.clauses.some((c) => /must be .* first/i.test(c.text)));
  assert.equal(
    handoffs(
      walk([
        transition('DRAFT', { operation: 'create', writeSite: '10:40' }),
        transition('APPROVED', { operation: 'update', writeSite: '50:80' }),
      ]),
    ).length,
    2,
  );
});

test('a checked runtime prior is told as checked without inventing a literal prior', () => {
  const checked = handoffs(walk([transition('PAID', { operation: 'update', checked: true })]))[0]!;
  assert.equal(checked.move!.checked, true);
  assert.ok(!checked.clauses.some((c) => c.key === 'tour.handoff.unchecked'));
  assert.ok(checked.clauses.every((c) => !c.text.includes('is  first')));
  const unchecked = handoffs(walk([transition('PAID', { operation: 'update' })]))[0]!;
  assert.equal(unchecked.move!.checked, false);
});

test('every reached lifecycle writer has a hand-off or an explicit unattached note', () => {
  const w = walk([transition('PAID', { operation: 'update' })], { depth: 4 });
  assert.ok(
    journey(w.index, w.flow).steps.some((s) => s.nodeId === writerId),
    'the walk reaches the writer',
  );
  assert.ok(
    handoffs(w).some((s) => s.move!.by === writerId) ||
      w.tour.notes.some((n) => /found, not attached to an action/i.test(n) && n.includes('payOrder')),
  );
});

test('outcome grouping retains the action closest to a writer reached by two actions', () => {
  const w = walk(
    [
      transition('DRAFT', { operation: 'create', writeSite: '10:40', when: 'not owner' }),
      transition('APPROVED', { operation: 'create', writeSite: '10:40', when: 'owner' }),
    ],
    { depth: 1, secondAction: true },
  );
  assert.equal(handoffs(w).length, 1);
  assert.equal(handoffs(w)[0]!.move!.outcomes!.length, 2);
  assert.ok(!w.tour.notes.some((n) => /found, not attached to an action/i.test(n)));
});

test('the move names the writing function and its business words rather than its gate label', () => {
  const move = handoffs(walk([transition('PAID', { operation: 'update' })], { gate: true }))[0]!;
  const clause = move.clauses.find((c) => c.role === 'move')!;
  assert.match(clause.text, /payOrder writes it/);
  assert.doesNotMatch(clause.text, /operator permission writes it/);
  assert.match(clause.biz, /Settle the order/);
  const plain = handoffs(walk([transition('PAID')]))[0]!.clauses.find((c) => c.role === 'move')!;
  assert.match(plain.text, /payOrder writes it/);
});

test('older lifecycle data keeps the existing create and unchecked fallback', () => {
  assert.equal(handoffs(walk([transition('DRAFT')]))[0]!.move!.creates, true);
  assert.equal(handoffs(walk([transition('PAID')]))[0]!.move!.checked, false);
});

test('a runtime prior contributes to the checked count without changing the old-graph fallback', () => {
  const life = {
    field: 'status',
    statuses: ['DRAFT', 'PAID'],
    provenance: [],
    transitions: [transition('PAID', { checked: true })],
  };
  assert.equal(lifecycleCounts(life).transitions.breakdown![0]!.n, 1);
  life.transitions = [transition('PAID')];
  assert.equal(lifecycleCounts(life).transitions.breakdown![0]!.n, 0);
});

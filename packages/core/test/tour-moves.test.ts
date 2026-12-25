import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDesignToFragment,
  buildIndex,
  journey,
  lifecycleCounts,
  tourOf,
  ask,
  flowSummary,
} from '../dist/index.js';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GraphNode, GraphEdge, GraphFragment, LifecycleTransition } from '../dist/index.js';

const writerId = 'orders::service.ts::payOrder';
function walk(
  transitions: LifecycleTransition[],
  options: { depth?: number; gate?: boolean; secondAction?: boolean; writer?: GraphNode } = {},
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
  const writer =
    options.writer ??
    node(writerId, options.gate ? 'guard' : 'function', options.gate ? 'payOrder: operator permission' : 'payOrder');
  if (options.gate) {
    writer.tags = ['action-gate'];
    writer.facets = { business: { description: 'Settle the order' } };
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

test('review B/O: a writer reached under an action is named as reached, never unattached', () => {
  const w = walk([transition('PAID', { operation: 'update' })], { depth: 4 });
  assert.ok(
    journey(w.index, w.flow).steps.some((s) => s.nodeId === writerId),
    'the walk reaches the writer',
  );
  assert.equal(handoffs(w).length, 0);
  assert.ok(w.tour.notes.some((n) => /reached from .*not on this walk/i.test(n) && n.includes('payOrder')));
  assert.ok(!w.tour.notes.some((n) => /not attached to an action/i.test(n)));
});

test('review D: unread operation or prior never becomes a positive create or unchecked claim', () => {
  const stop = handoffs(walk([transition('DRAFT', { unread: ['operation', 'prior'] })]))[0]!;
  assert.ok(!stop.move!.creates);
  assert.ok(!stop.clauses.some((c) => c.key === 'tour.handoff.creates' || c.key === 'tour.handoff.unchecked'));
  assert.ok(stop.clauses.some((c) => /not read/i.test(c.text)));
});

test('review I: ask names a checked current status without an empty literal prior', () => {
  const w = walk([transition('PAID', { operation: 'update', checked: true })]);
  const answer = ask(w.index, 'Who sets an order to paid?');
  const text = JSON.stringify(answer);
  assert.ok(!text.includes('is  first'));
  assert.match(text, /current status/);
});

test('review J: the writer business words come from extraction', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tour-writer-'));
  try {
    writeFileSync(
      join(root, 'service.ts'),
      '/** @business Settle the order */\nexport function payOrder() { return 1; }',
    );
    const { createParser } = await import(new URL('../../code-parser/dist/index.js', import.meta.url).href);
    const { tsJsAdapter } = await import(new URL('../../code-parser/dist/tsjs.js', import.meta.url).href);
    const result = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
    const writer = result.graph.nodes.find((n: GraphNode) => n.id === writerId)!;
    assert.equal(writer.facets.business.description, 'Settle the order');
    const stop = handoffs(walk([transition('PAID', { operation: 'update' })], { writer }))[0]!;
    assert.match(stop.clauses.find((c) => c.role === 'move')!.biz, /Settle the order/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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

test('review M: separate moves cite their own write site and line', () => {
  const w = walk([
    transition('PAID', { from: 'DRAFT', writeSite: '10:40', line: 8, operation: 'update' }),
    transition('PAID', { from: 'APPROVED', writeSite: '50:80', line: 19, operation: 'update' }),
  ]);
  const stops = handoffs(w);
  assert.equal(stops.length, 2);
  assert.ok(stops[0]!.clauses.some((c) => c.vars.at?.endsWith(':8')));
  assert.ok(stops[1]!.clauses.some((c) => c.vars.at?.endsWith(':19')));
});

test('review B: a shared helper does not repeat moves for records this journey never touches', () => {
  const w = walk([transition('PAID', { operation: 'update' })], { depth: 4 });
  const table = structuredClone(w.index.byId.get('orders::table::orders')!);
  table.id = 'orders::table::notifications';
  table.name = 'notifications';
  w.index.byId.set(table.id, table);
  assert.ok(!tourOf(w.index, w.flow)!.notes.some((n) => n.includes('notification')));
});

test('review L: a kind precondition never supplies the prior status', () => {
  const w = walk([transition('PAID', { operation: 'update', checked: true })]);
  const id = 'orders::precondition::kind';
  w.index.byId.set(id, {
    id,
    kind: 'rule',
    name: 'Kind',
    tags: [],
    precondition: { table: 'orders::table::orders' },
  } as unknown as GraphNode);
  for (const sg of flowSummary(w.index, w.flow)!.sum.segments)
    for (const mo of sg.moments)
      if (mo.preconditions?.moves.length)
        mo.preconditions.preconditions.push({
          id,
          relation: 'own',
          field: 'kind',
          requires: ['INTERNAL'],
          tier: 'technical',
        } as any);
  const stop = tourOf(w.index, w.flow)!.stops.find((s) => s.kind === 'handoff')!;
  assert.ok(!stop.clauses.some((c) => c.role === 'check' && c.text.includes('INTERNAL')));
  assert.ok(stop.clauses.some((c) => c.key === 'tour.move.checkedCurrent'));
});

test('review B: a directly called transaction helper stays attached to its screen action', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tour-transaction-'));
  try {
    writeFileSync(
      join(root, 'service.ts'),
      `export async function handler(order: any) {
      return withTx(async (repos) => { await payOrder(repos, order); });
    }
    export function payOrder(repos: any, order: any) { return db.orders.update({id:order.id},{status:'PAID'}); }`,
    );
    const { createParser } = await import(new URL('../../code-parser/dist/index.js', import.meta.url).href);
    const { tsJsAdapter } = await import(new URL('../../code-parser/dist/tsjs.js', import.meta.url).href);
    const result = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
    const w = walk([transition('PAID', { operation: 'update' })]);
    const nodes = new Map([...w.index.byId.values(), ...result.graph.nodes].map((n) => [n.id, n]));
    nodes.set('orders::table::orders', w.index.byId.get('orders::table::orders')!);
    const edges = [...w.index.out.values()].flat().filter((e) => !(e.kind === 'calls' && e.to === writerId));
    edges.push(...result.graph.edges, {
      id: 'route-handler',
      kind: 'calls',
      from: 'orders::api.ts::POST /orders/pay',
      to: 'orders::service.ts::handler',
    });
    const index = buildIndex([...nodes.values()], edges);
    const tour = tourOf(index, w.flow)!;
    assert.ok(!tour.notes.some((n) => /not attached to an action/i.test(n)));
    assert.equal(tour.stops.filter((s) => s.kind === 'handoff').length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('review B: a switched-off writer is named with its switch, never as unattached', () => {
  const w = walk([transition('PAID', { operation: 'update' })]);
  const edges = [...w.index.out.values()]
    .flat()
    .map((e) =>
      e.kind === 'calls' && e.to === writerId
        ? { ...e, meta: { inactive: true, whenFlag: 'ENABLE_PAYMENT', whenValue: false, whenAt: 'flags.ts:1' } }
        : e,
    );
  edges.push({ id: 'read-orders', kind: 'reads', from: 'orders::page::/orders', to: 'orders::table::orders' });
  const index = buildIndex([...w.index.byId.values()], edges);
  const tour = tourOf(index, w.flow)!;
  assert.ok(!tour.notes.some((n) => /not attached to an action/i.test(n)));
  assert.ok(tour.notes.some((n) => /ENABLE_PAYMENT/.test(n)));
  assert.equal(tour.stops.filter((s) => s.kind === 'handoff').length, 0);
});

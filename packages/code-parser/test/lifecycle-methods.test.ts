import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';

const schema = `export const migration = \`CREATE TABLE orders (
  id text PRIMARY KEY,
  status text CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'PAID', 'CANCELLED'))
);\`;`;

async function ingest(files: Record<string, string>, occurrences = true) {
  const root = mkdtempSync(join(tmpdir(), 'lifecycle-methods-'));
  try {
    for (const [path, source] of Object.entries({ 'schema.ts': schema, ...files })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), source);
    }
    const adapter: typeof tsJsAdapter = occurrences
      ? tsJsAdapter
      : {
          ...tsJsAdapter,
          ingest: (root, options) => tsJsAdapter.ingest(root, { ...options, occurrences: false }),
        };
    return await createParser({ adapters: [adapter] }).parseRepository({ root, sourceId: 'orders' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const moves = (result: Awaited<ReturnType<typeof ingest>>) =>
  result.graph.nodes
    .find((n) => n.id === 'orders::table::orders')!
    .lifecycle!.transitions.map((t) => ({
      from: t.from,
      to: t.to,
      by: t.by.split('::').pop(),
      when: t.when,
    }));

test('repository update methods use the written parameter, resolving literal, enum, const and ternary callers', async () => {
  const result = await ingest({
    'states.ts': `export enum OrderStatus { Draft = 'DRAFT', Approved = 'APPROVED' }
export const Status = { Submitted: 'SUBMITTED', Paid: 'PAID', Cancelled: 'CANCELLED' } as const;`,
    'barrel.ts': `export { OrderStatus as State, Status } from './states';`,
    'repository.ts': `export class OrderRepository {
  async setStatus(id: string, next: string, label: string) {
    return db.orders.update({ id }, { status: next, label });
  }
}`,
    'service.ts': `import { OrderRepository } from './repository';
import { State, Status as States } from './barrel';
const repo = new OrderRepository();
export async function submit() { return repo.setStatus('order-1', States.Submitted, 'audit'); }
export async function approve(id: string) { return repo.setStatus(id, State.Approved, 'audit'); }
export async function settle(id: string, paid: boolean) {
  return repo.setStatus(id, paid ? States.Paid : 'CANCELLED', 'audit');
}
export async function cancel(id: string, yes: boolean) {
  return repo.setStatus(id, yes ? States.Cancelled : 'CANCELLED', 'audit');
}
export async function reset() { return repo.setStatus('order-2', 'DRAFT', 'audit'); }`,
  });
  assert.deepEqual(moves(result), [
    { from: undefined, to: 'DRAFT', by: 'reset', when: undefined },
    { from: undefined, to: 'SUBMITTED', by: 'submit', when: undefined },
    { from: undefined, to: 'APPROVED', by: 'approve', when: undefined },
    { from: undefined, to: 'PAID', by: 'settle', when: 'paid' },
    { from: undefined, to: 'CANCELLED', by: 'cancel', when: undefined },
    { from: undefined, to: 'CANCELLED', by: 'settle', when: 'not paid' },
  ]);
  assert.equal(result.analysis.complete, true);
});

test('SQL parameter bindings and tagged patches carry the checked prior status to each individual caller', async () => {
  for (const occurrences of [true, false]) {
    const result = await ingest(
      {
        'repository.ts': `export class OrderRepository {
  async updateStatus(id: string, next: string, from: string) {
    return pool.query('UPDATE orders SET status = $2 WHERE id = $1 AND status = $3', [id, next, from]);
  }
  async transition(id: string, from: string, patch: { status: string }) {
    return sql\`UPDATE orders SET status = \${patch.status} WHERE id = \${id} AND status = \${from}\`;
  }
}`,
        'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function approve(id: string) {
  await repo.transition(id, 'SUBMITTED', { status: 'APPROVED' });
}
export async function settle(id: string) {
  await repo.updateStatus(id, 'PAID', 'APPROVED');
  await repo.updateStatus(id, 'CANCELLED', 'DRAFT');
}`,
      },
      occurrences,
    );
    assert.deepEqual(moves(result), [
      { from: 'SUBMITTED', to: 'APPROVED', by: 'approve', when: undefined },
      { from: 'APPROVED', to: 'PAID', by: 'settle', when: undefined },
      { from: 'DRAFT', to: 'CANCELLED', by: 'settle', when: undefined },
    ]);
    const transitions = result.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
    assert.deepEqual(
      transitions.map((t) => [t.via, t.line]),
      [
        ['update-call', 4],
        ['update-call', 7],
        ['update-call', 8],
      ],
    );
  }
});

test('a status-named method that writes another column cannot mint a transition', async () => {
  const result = await ingest({
    'repository.ts': `export class OrderRepository {
  async setStatus(id: string, status: string) {
    return pool.query('UPDATE orders SET note = $2 WHERE id = $1', [id, status]);
  }
  async transition(id: string, patch: { status: string }) {
    return db.orders.update({ id }, { note: patch.status });
  }
}`,
    'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function annotate(id: string) { await repo.setStatus(id, 'PAID'); }
export async function describe(id: string) { await repo.transition(id, { status: 'APPROVED' }); }`,
  });
  assert.deepEqual(moves(result), []);
});

test('unreadable status arguments are reported without using an ID, another literal or a shadowed constant', async () => {
  const result = await ingest({
    'states.ts': `export const Status = { Paid: 'PAID' } as const;`,
    'repository.ts': `export class OrderRepository {
  async setStatus(id: string, next: string, audit: string) {
    return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]);
  }
}`,
    'service.ts': `import { OrderRepository } from './repository';
import { Status } from './states';
const repo = new OrderRepository();
export async function unknown(next: string) { await repo.setStatus('DRAFT', next, 'PAID'); }
export async function partial(id: string, yes: boolean, next: string) {
  await repo.setStatus(id, yes ? 'APPROVED' : next, 'audit');
}
export async function shadow(id: string, Status: { Paid: string }) {
  await repo.setStatus(id, Status.Paid, 'audit');
}
export async function local(id: string) {
  const next = 'SUBMITTED' as const;
  await repo.setStatus(id, next, 'audit');
}`,
  });
  assert.deepEqual(moves(result), [{ from: undefined, to: 'SUBMITTED', by: 'local', when: undefined }]);
  const gaps = result.analysis.diagnostics.filter((d) => d.reason === 'status-write');
  assert.deepEqual(
    gaps.map((d) => [d.path, d.line, d.nodeId?.split('::').pop()]),
    [
      ['service.ts', 4, 'unknown'],
      ['service.ts', 6, 'partial'],
      ['service.ts', 9, 'shadow'],
    ],
  );
  assert.ok(gaps.every((d) => /not read/.test(d.message)));
  assert.equal(result.analysis.complete, false);
  for (const name of ['unknown', 'partial', 'shadow'])
    assert.ok(result.graph.nodes.find((n) => n.name === name)!.tags.includes('unresolved:status-write'));
});

test('transaction-scope and this receivers keep call-site writers, including a caller behind a false constant', async () => {
  const result = await ingest({
    'repository.ts': `export class OrderRepository {
  async transition(id: string, patch: { status: string }) {
    return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]);
  }
}`,
    'service.ts': `import { OrderRepository } from './repository';
const OFF = false;
export class OrderService {
  constructor(private repos: { orders: OrderRepository }) {}
  async approve(id: string) {
    return withOps(async (scope: { orders: OrderRepository }) => {
      await scope.orders.transition(id, { status: 'APPROVED' });
    });
  }
  async pay(id: string) {
    if (OFF) await this.repos.orders.transition(id, { status: 'PAID' });
  }
}`,
  });
  assert.deepEqual(moves(result), [
    { from: undefined, to: 'APPROVED', by: 'OrderService.approve', when: undefined },
    { from: undefined, to: 'PAID', by: 'OrderService.pay', when: undefined },
  ]);
  assert.ok(
    result.graph.edges.some((e) => e.from.endsWith('::OrderService.pay') && e.kind === 'calls' && e.meta?.inactive),
  );
  assert.ok(
    result.graph.edges.some((e) => e.from.endsWith('::OrderService.approve') && e.kind === 'calls' && e.meta?.tx),
  );
});

test('an argument assigned to the status field is credited to the caller that saves the record', async () => {
  const result = await ingest({
    'assign.ts': `export function assignStatus(order: { status: string }, next: string) { order.status = next; }`,
    'service.ts': `import { assignStatus } from './assign';
export async function submit(order: { id: string; status: string }) {
  assignStatus(order, 'SUBMITTED');
  await db.orders.update({ id: order.id }, order);
}`,
  });
  assert.deepEqual(moves(result), [{ from: undefined, to: 'SUBMITTED', by: 'submit', when: undefined }]);
});

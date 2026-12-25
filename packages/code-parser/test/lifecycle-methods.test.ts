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
  async realStatus(id: string, next: string) {
    return db.orders.update({ id }, { status: next });
  }
  async updateStatus(note: string) {
    return pool.query('INSERT INTO orders (note) VALUES ($1)', [note]);
  }
}`,
    'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function annotate(id: string) { await repo.setStatus(id, 'PAID'); }
export async function describe(id: string) { await repo.transition(id, { status: 'APPROVED' }); }
export async function insertNote() { await repo.updateStatus('CANCELLED'); }
export async function submit(id: string) { await repo.realStatus(id, 'SUBMITTED'); }`,
  });
  assert.deepEqual(moves(result), [{ from: undefined, to: 'SUBMITTED', by: 'submit', when: undefined }]);
});

const gapAt = (r: Awaited<ReturnType<typeof ingest>>, name: string) =>
  r.analysis.diagnostics.some((d) => d.reason === 'status-write' && d.nodeId?.endsWith(`::${name}`));

for (const [
  shape,
  body,
  method = 'transition',
  signature = 'id: string, patch: { status: string }',
  argument = "{ status: 'PAID' }",
] of [
  ['Drizzle set', 'return db.update(orders).set({ status: patch.status });'],
  ['whole patch', 'return db.orders.update({ id }, patch);'],
  ['spread patch', 'return db.orders.update({ id }, { ...patch });'],
  [
    'destructured parameter',
    'return db.orders.update({ id }, { status });',
    'transition',
    'id: string, { status }: { status: string }',
  ],
  [
    'defaulted parameter',
    'return db.orders.update({ id }, { status: next });',
    'setStatus',
    "id: string, next = 'DRAFT'",
    "'PAID'",
  ],
  ['forwarding service', 'return storage.transition(id, patch);'],
  ['named SQL', "const q = 'UPDATE orders SET status = $2 WHERE id = $1'; return pool.query(q, [id, patch.status]);"],
  [
    'query config',
    "return pool.query({ text: 'UPDATE orders SET status = $2 WHERE id = $1', values: [id, patch.status] });",
  ],
  [
    'SQL expression',
    "return pool.query('UPDATE orders SET status = COALESCE($2, status) WHERE id = $1', [id, patch.status]);",
  ],
  [
    'positional named SQL',
    "const q = 'UPDATE orders SET status = $2 WHERE id = $1'; return pool.query(q, [id, next]);",
    'setStatus',
    'id: string, next: string',
    "'PAID'",
  ],
] as const) {
  test(`unreadable ${shape} bodies retain a supported transition or report the call as not read`, async () => {
    const r = await ingest({
      'repository.ts': `class Storage { async transition(id: string, patch: { status: string }) {
  return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]);
} }
const storage = new Storage();
export class OrderRepository extends Storage { async ${method}(${signature}) { ${body} } }`,
      'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function pay(id: string) { return repo.${method}(id, ${argument}); }`,
    });
    const kept = moves(r).some((m) => m.by === 'pay' && m.to === 'PAID');
    assert.ok(kept, shape);
    if (
      [
        'whole patch',
        'spread patch',
        'forwarding service',
        'named SQL',
        'query config',
        'positional named SQL',
      ].includes(shape)
    )
      assert.ok(gapAt(r, 'pay'), `${shape} retains the legacy move with an unread-body diagnostic`);
    if (shape === 'SQL expression')
      assert.ok(!gapAt(r, 'pay'), 'COALESCE of the bound status and the same column is readable');
  });
}

test('interface implementations agree on one transition, and disagreement is reported without choosing a target', async () => {
  for (const [disagree, differentPrior] of [
    [false, false],
    [true, false],
    [false, true],
  ]) {
    const r = await ingest({
      'repository.ts': `export interface Store { setStatus(id: string, next: string, from: string): Promise<unknown> }
export class First implements Store { async setStatus(id: string, next: string, from: string) {
  return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]);
} }
export class Second implements Store { async setStatus(id: string, next: string, from: string) {
  return pool.query('UPDATE ${disagree ? 'invoices' : 'orders'} SET status = $2 WHERE id = $1${differentPrior ? ' AND status = $3' : ''}', [id, next, from]);
} }`,
      'service.ts': `import { Store } from './repository';
export async function pay(repo: Store, id: string) { return repo.setStatus(id, 'PAID', 'APPROVED'); }`,
    });
    assert.equal(r.graph.edges.filter((e) => e.from.endsWith('::pay') && e.kind === 'calls').length, 2);
    assert.deepEqual(moves(r), disagree ? [] : [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
    assert.equal(gapAt(r, 'pay'), disagree);
  }
});

test('later explicit status properties override spreads at the caller and the database patch', async () => {
  const r = await ingest({
    'repository.ts': `export class OrderRepository { async transition(id: string, patch: { status: string }) {
  return db.orders.update({ id }, { ...patch, status: patch.status });
} }`,
    'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function approve(id: string, rest: object) { return repo.transition(id, { ...rest, status: 'APPROVED' }); }
export async function overwritten(id: string, rest: object) { return repo.transition(id, { status: 'PAID', ...rest }); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'APPROVED', by: 'approve', when: undefined }]);
  assert.ok(gapAt(r, 'overwritten'));
});

test('a SQL repository and its in-memory interface twin credit one patch-status move', async () => {
  const r = await ingest({
    'repository.ts': `export interface OrderStore { transition(id: string, from: string, patch: { status: string }): Promise<unknown> }
export class OrderRepository implements OrderStore {
  async transition(id: string, from: string, patch: { status: string }) {
    return pool.query('UPDATE orders SET status = $2 WHERE id = $1 AND status = $3', [id, patch.status, from]);
  }
}`,
    'in-memory.ts': `import { OrderStore } from './repository';
export class InMemoryOrderRepository implements OrderStore {
  rows = new Map<string, { status: string }>();
  async transition(id: string, from: string, patch: { status: string }) {
    const row = this.rows.get(id); if (row) row.status = patch.status;
  }
}`,
    'service.ts': `import { OrderStore } from './repository';
export async function pay(repo: OrderStore, id: string) { return repo.transition(id, 'APPROVED', { status: 'PAID' }); }`,
  });
  assert.deepEqual(moves(r), [{ from: 'APPROVED', to: 'PAID', by: 'pay', when: undefined }]);
  const calls = r.graph.edges.filter((e) => e.kind === 'calls' && e.from.endsWith('::pay'));
  assert.equal(calls.length, 1);
  assert.ok(calls[0]!.to.endsWith('::OrderRepository.transition'));
  assert.ok(calls[0]!.resolution?.alternatives?.some((id) => id.endsWith('::InMemoryOrderRepository.transition')));
  assert.equal(r.analysis.complete, true);
});

test('a call-returning receiver and its inner call have separate full-span identities', async () => {
  for (const occurrences of [true, false]) {
    const r = await ingest(
      {
        'repository.ts': `export class OrderRepository { async transition(id: string, patch: { status: string }) {
  return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]);
} }
export function repos(tx: { orders: OrderRepository }) { return tx; }`,
        'service.ts': `import { OrderRepository, repos } from './repository';
export async function pay(tx: { orders: OrderRepository }, id: string) {
  return repos(tx).orders.transition(id, { status: 'PAID' });
}`,
      },
      occurrences,
    );
    assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
  }
});

test('a plain SQL template binds dollar parameters from the query array rather than its interpolations', async () => {
  const r = await ingest({
    'repository.ts': `export class OrderRepository { async setStatus(next: string, extra: string) {
  return pool.query(\`UPDATE orders SET status = $1 \${extra}\`, [next]);
} }`,
    'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function pay() { return repo.setStatus('PAID', 'CANCELLED'); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
});

test('assignment helpers require the assigned parameter object to be the object that is saved', async () => {
  const r = await ingest({
    'assign.ts': `const cache = { status: 'DRAFT' };
export function cacheStatus(order: object, next: string) { cache.status = next; }
export function assignStatus(order: { status: string }, next: string) { order.status = next; }`,
    'service.ts': `import { cacheStatus, assignStatus } from './assign';
export async function wrongRoot(row: any) { cacheStatus(row, 'PAID'); return db.orders.update({ id: row.id }, row); }
export async function wrongObject(row: any, other: any) { assignStatus(other, 'PAID'); return db.orders.update({ id: row.id }, row); }
export async function save(row: any) { assignStatus(row, 'SUBMITTED'); return db.orders.update({ id: row.id }, row); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'SUBMITTED', by: 'save', when: undefined }]);
});

test('an unread repository prior falls back to the caller guard, and another table cannot supply the prior', async () => {
  const r = await ingest({
    'repository.ts': `export class OrderRepository {
async setStatus(id: string, next: string, from: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1 AND status = $3', [id, next, from]); }
async joined(id: string, next: string, from: string) { return pool.query('UPDATE orders SET status = $2 FROM invoices i WHERE i.status = $3 AND orders.id = $1', [id, next, from]); }
async compareOnly(id: string, next: string) { return pool.query('UPDATE orders SET note = CASE WHEN status = $2 THEN note ELSE note END WHERE id = $1', [id, next]); }
}`,
    'service.ts': `import { OrderRepository } from './repository';
const repo = new OrderRepository();
export async function pay(row: any, before: string) { if (row.status !== 'APPROVED') throw new Error(); return repo.setStatus(row.id, 'PAID', before); }
export async function joined(id: string) { return repo.joined(id, 'SUBMITTED', 'DRAFT'); }
export async function compareOnly(id: string) { return repo.compareOnly(id, 'CANCELLED'); }`,
  });
  assert.deepEqual(moves(r), [
    { from: undefined, to: 'SUBMITTED', by: 'joined', when: undefined },
    { from: 'APPROVED', to: 'PAID', by: 'pay', when: undefined },
  ]);
});

test('diamond export-star barrels resolve the same declaring constant once', async () => {
  const r = await ingest({
    'states.ts': `export const Status = { Paid: 'PAID' } as const;`,
    'left.ts': `export * from './states';`,
    'right.ts': `export * from './states';`,
    'barrel.ts': `export * from './left'; export * from './right';`,
    'repository.ts': `export class OrderRepository { async setStatus(next: string) { return pool.query('UPDATE orders SET status = $1', [next]); } }`,
    'service.ts': `import { OrderRepository } from './repository'; import { Status } from './barrel';
const repo = new OrderRepository(); export async function pay() { return repo.setStatus(Status.Paid); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
});

test('ordinary metadata Map.set calls do not report unread record status writes', async () => {
  const r = await ingest({
    'index.ts': `export function makeIndex() { const index = new Map(); index.set('orders', { status: 'ready' }); return index; }
export function view() { return makeIndex(); }`,
  });
  assert.deepEqual(
    r.analysis.diagnostics.filter((d) => d.reason === 'status-write'),
    [],
  );
  assert.equal(r.analysis.complete, true);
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

test('an unresolved super forwarding call has no known record write on main either', async () => {
  const r = await ingest({
    'repository.ts': `class Storage { async transition(id: string, patch: { status: string }) {
  return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]);
} }
export class OrderRepository extends Storage { async transition(id: string, patch: { status: string }) { return super.transition(id, patch); } }`,
    'service.ts': `import { OrderRepository } from './repository'; const repo = new OrderRepository();
export async function pay(id: string) { return repo.transition(id, { status: 'PAID' }); }`,
  });
  assert.deepEqual(moves(r), []);
  assert.deepEqual(
    r.analysis.diagnostics.filter((d) => d.reason === 'status-write'),
    [],
  );
});

for (const save of ['this.repo.save(order)', 'em.persist(order)', 'db.update(orders).set(order)']) {
  test(`entity assignment saved through ${save} retains its known move`, async () => {
    const r = await ingest({
      'repository.ts': `export class Storage {
  async save(order: any) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [order.id, order.status]); }
  async persist(order: any) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [order.id, order.status]); }
}
export class OrderRepository {
  constructor(private repo: Storage) {}
  async setStatus(order: any, next: string, em: Storage) { order.status = next; await ${save}; }
}`,
      'service.ts': `import { OrderRepository, Storage } from './repository';
const storage = new Storage(); const repo = new OrderRepository(storage);
export async function pay(order: any) { return repo.setStatus(order, 'PAID', storage); }`,
    });
    assert.ok(moves(r).some((m) => m.by === 'pay' && m.to === 'PAID'));
  });
}

for (const [shape, body] of [
  ['SET-list interpolation', 'return sql`UPDATE orders SET updated_at = now(), ${sql(patch)} WHERE id = ${id}`;'],
  [
    'plain SET-list interpolation',
    "const sets = buildSets(patch); return pool.query(`UPDATE orders SET updated_at = now(), ${sets.join(', ')} WHERE id = $1`, [id]);",
  ],
  [
    'non-status write followed by forwarding',
    'await db.audit.insert({ orderId: id }); return storage.transition(id, patch);',
  ],
  [
    'nested SELECT in SET',
    "return pool.query('UPDATE orders SET total = (SELECT total FROM totals WHERE order_id = $1), status = $2 WHERE id = $1', [id, patch.status]);",
  ],
]) {
  test(`a readable non-status fragment cannot hide ${shape}`, async () => {
    const r = await ingest({
      'repository.ts': `class Storage { async transition(id: string, patch: any) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]); } }
const storage = new Storage();
export class OrderRepository { async transition(id: string, patch: any) { ${body} } }`,
      'service.ts': `import { OrderRepository } from './repository'; const repo = new OrderRepository();
export async function pay(id: string) { return repo.transition(id, { status: 'PAID' }); }`,
    });
    assert.ok(moves(r).some((m) => m.by === 'pay' && m.to === 'PAID'));
    assert.ok(gapAt(r, 'pay'));
  });
}

test('a Drizzle status sink names its table even when the method writes an event table too', async () => {
  const r = await ingest({
    'zz-schema.ts': `import { pgTable, text } from 'drizzle-orm/pg-core';
export const orderRows = pgTable('orders', { id: text(), status: text() });
export const orderEvents = pgTable('order_events', { id: text(), orderId: text() });`,
    'repository.ts': `import { orderRows, orderEvents } from './zz-schema';
export class OrderRepository { async transition(id: string, patch: any) {
  await db.update(orderRows).set({ status: patch.status });
  await db.insert(orderEvents).values({ orderId: id });
} }`,
    'service.ts': `import { OrderRepository } from './repository'; const repo = new OrderRepository();
export async function pay(id: string) { return repo.transition(id, { status: 'PAID' }); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
});

test('one unread implementation is uncertainty rather than disagreement with a shared legacy move', async () => {
  const r = await ingest({
    'repository.ts': `export interface Store { transition(id: string, patch: any): Promise<unknown> }
export class First implements Store { async transition(id: string, patch: any) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]); } }
export class Second implements Store { async transition(id: string, patch: any) { return db.orders.update({ id }, patch); } }`,
    'service.ts': `import { Store } from './repository';
export async function pay(repo: Store, id: string) { return repo.transition(id, { status: 'PAID' }); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
  assert.ok(gapAt(r, 'pay'));
});

test('plain insert and update callers need status evidence before receiving a status-write diagnostic', async () => {
  const r = await ingest({
    'other-schema.ts': `export const migration = 'CREATE TABLE sessions (id text, token text); CREATE TABLE addresses (id text, street text);';`,
    'repository.ts': `export class Storage {
  async saveSession(row: any) { return db.sessions.insert(row); }
  async updateAddress(id: string, patch: any) { return db.addresses.update({ id }, patch); }
  async setStatus(id: string, next: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]); }
}`,
    'service.ts': `import { Storage } from './repository'; const repo = new Storage();
export async function seed(row: any) { return repo.saveSession(row); }
export async function address(id: string, patch: any) { return repo.updateAddress(id, patch); }
export async function pay(id: string) { return repo.setStatus(id, 'PAID'); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
  assert.deepEqual(
    r.analysis.diagnostics.filter((d) => d.reason === 'status-write'),
    [],
  );
});

test('a flat twenty-module barrel resolves its later status constant', async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 20; i++)
    files[`value${i}.ts`] =
      i === 19 ? "export const Status = { Paid: 'PAID' } as const;" : `export const value${i} = '${i}';`;
  files['barrel.ts'] = Array.from({ length: 20 }, (_, i) => `export * from './value${i}';`).join('\n');
  const r = await ingest({
    ...files,
    'repository.ts': `export class Storage { async setStatus(next: string) { return pool.query('UPDATE orders SET status = $1', [next]); } }`,
    'service.ts': `import { Storage } from './repository'; import { Status } from './barrel'; const repo = new Storage();
export async function pay() { return repo.setStatus(Status.Paid); }`,
  });
  assert.deepEqual(moves(r), [{ from: undefined, to: 'PAID', by: 'pay', when: undefined }]);
});

test('React setters and Map.set cannot borrow a table-writing call with the same tail name', async () => {
  const r = await ingest(
    {
      'repository.ts': `export class Store {
  async setStatus(id: string, next: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]); }
  async setState(id: string, next: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]); }
  async set(id: string, patch: any) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, patch.status]); }
}`,
      'service.ts': `import { Store } from './repository'; const repo = new Store();
export async function render(id: string, store: Store) {
  setStatus('PAID'); await repo.setStatus(id, 'SUBMITTED');
  setState('PAID'); await repo.setState(id, 'APPROVED');
  const m = new Map(); m.set(id, { status: 'PAID' }); await store.set(id, { status: 'CANCELLED' });
}`,
    },
    false,
  );
  assert.deepEqual(moves(r), [
    { from: undefined, to: 'SUBMITTED', by: 'render', when: undefined },
    { from: undefined, to: 'APPROVED', by: 'render', when: undefined },
    { from: undefined, to: 'CANCELLED', by: 'render', when: undefined },
  ]);
  assert.deepEqual(
    r.analysis.diagnostics.filter((d) => d.reason === 'status-write'),
    [],
  );
});

test('unread-call details stay on the calling function and edge, never its derived precondition', async () => {
  const r = await ingest({
    'repository.ts': `export class Store {
  async setStatus(id: string, next: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]); }
  async patchStatus(id: string, patch: any) { return db.orders.update({ id }, patch); }
}`,
    'service.ts': `import { Store } from './repository';
const repo = new Store();
export async function pay(order: any) {
  if (order.status !== 'APPROVED') throw new Error('approved only');
  await repo.setStatus(order.id, 'PAID');
  await repo.patchStatus(order.id, { status: 'CANCELLED' });
}`,
  });
  assert.ok(moves(r).some((m) => m.by === 'pay' && m.to === 'PAID'));
  const rules = r.graph.nodes.filter((n) => n.precondition?.action.endsWith('::pay'));
  assert.ok(rules.length);
  assert.ok(rules.every((n) => !n.tags.some((t) => t.startsWith('unresolved:status-write'))));
  const gap = r.analysis.diagnostics.find((d) => d.reason === 'status-write' && d.nodeId?.endsWith('::pay'))!;
  assert.match(gap.message, /repo\.patchStatus/);
  assert.match(gap.message, /service\.ts:6/);
  const calls = r.graph.edges.filter((e) => e.kind === 'calls' && e.from.endsWith('::pay'));
  assert.match(
    calls.find((e) => e.to.endsWith('Store.patchStatus'))!.resolution!.note!,
    /repo\.patchStatus.*service\.ts:6/,
  );
  assert.doesNotMatch(calls.find((e) => e.to.endsWith('Store.setStatus'))!.resolution!.note!, /not read/);
});

test('create and update operations are retained, and ternary outcomes share one write site', async () => {
  const r = await ingest({
    'service.ts': `export async function create(owner: boolean) {
  return db.orders.insert({ status: owner ? 'APPROVED' : 'DRAFT' });
}
export async function reset(order: any) { return db.orders.update({ id: order.id }, { status: 'DRAFT' }); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions as {
    by: string;
    operation?: string;
    writeSite?: string;
  }[];
  const create = rows.filter((t) => t.by.endsWith('::create'));
  assert.equal(create.length, 2);
  assert.ok(create.every((t) => t.operation === 'create'));
  assert.ok(create[0]!.writeSite && create[0]!.writeSite === create[1]!.writeSite);
  assert.equal(rows.find((t) => t.by.endsWith('::reset'))!.operation, 'update');
});

test('a status check on another instance is not the moved record prior', async () => {
  const r = await ingest({
    'service.ts': `export async function pay(order: any, otherId: string) {
  const target = await db.orders.findOne({ id: otherId });
  if (target.status !== 'APPROVED') throw new Error('target must be approved');
  return db.orders.update({ id: order.id }, { status: 'PAID' });
}
export async function own(order: any) {
  if (order.status !== 'APPROVED') throw new Error('order must be approved');
  return db.orders.update({ id: order.id }, { status: 'PAID' });
}
export async function loaded(id: string) {
  const row = await db.orders.findOne({ id });
  if (row.status !== 'APPROVED') throw new Error('approved only');
  return db.orders.update({ id }, { status: 'PAID' });
}
export async function differentId(id: string, otherId: string) {
  const target = await db.orders.findOne({ id: otherId });
  if (target.status !== 'APPROVED') throw new Error('target only');
  return db.orders.update({ id }, { status: 'PAID' });
}
export async function after(order: any) {
  await db.orders.update({ id: order.id }, { status: 'PAID' });
  if (order.status !== 'APPROVED') throw new Error('too late');
}
export async function mutable(id: string) {
  let row = await db.orders.findOne({ id });
  row = { status: 'APPROVED' };
  if (row.status !== 'APPROVED') throw new Error('another value');
  return db.orders.update({ id }, { status: 'PAID' });
}`,
  });
  assert.equal(moves(r).find((m) => m.by === 'pay')!.from, undefined);
  assert.equal(moves(r).find((m) => m.by === 'own')!.from, 'APPROVED');
  assert.equal(moves(r).find((m) => m.by === 'loaded')!.from, 'APPROVED');
  assert.equal(moves(r).find((m) => m.by === 'differentId')!.from, undefined);
  assert.equal(moves(r).find((m) => m.by === 'after')!.from, undefined);
  assert.equal(moves(r).find((m) => m.by === 'mutable')!.from, undefined);
  assert.ok(!r.graph.nodes.some((n) => n.precondition?.action.endsWith('::pay') && n.precondition.relation === 'own'));
});

test('compare-and-set checks the moved row status, never another row status', async () => {
  const r = await ingest({
    'repository.ts': `export class Store { async transition(id: string, from: string, patch: any) {
  return pool.query('UPDATE orders SET status = $2 WHERE id = $1 AND status = $3', [id, patch.status, from]);
} }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
export async function pay(order: any) { return repo.transition(order.id, order.status, { status: 'PAID' }); }
export async function wrong(order: any, other: any) { return repo.transition(order.id, other.status, { status: 'PAID' }); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions as {
    by: string;
    checked?: boolean;
    from?: string;
  }[];
  assert.equal(rows.find((t) => t.by.endsWith('::pay'))!.checked, true);
  assert.equal(rows.find((t) => t.by.endsWith('::pay'))!.from, undefined);
  assert.ok(!rows.find((t) => t.by.endsWith('::wrong'))!.checked);
});

test('a require/assert guard supplies the prior only for its matching written variable', async () => {
  for (const name of ['requireApproved', 'assertApproved']) {
    const r = await ingest({
      'service.ts': `function ${name}(row: any) {
  if (row.status !== 'APPROVED') throw new Error('approved only');
}
export async function pay(order: any) {
  ${name}(order); return db.orders.update({ id: order.id }, { status: 'PAID' });
}
export async function wrong(order: any, other: any) {
  ${name}(other); return db.orders.update({ id: order.id }, { status: 'PAID' });
}
export async function after(order: any) {
  await db.orders.update({ id: order.id }, { status: 'PAID' }); ${name}(order);
}
export async function optional(order: any, yes: boolean) {
  if (yes) ${name}(order); return db.orders.update({ id: order.id }, { status: 'PAID' });
}
export async function sameBranch(order: any, yes: boolean) {
  if (yes) { ${name}(order); return db.orders.update({ id: order.id }, { status: 'PAID' }); }
}`,
    });
    assert.equal(moves(r).find((m) => m.by === 'pay')!.from, 'APPROVED', name);
    assert.equal(moves(r).find((m) => m.by === 'wrong')!.from, undefined, name);
    assert.equal(moves(r).find((m) => m.by === 'after')!.from, undefined, name);
    assert.equal(moves(r).find((m) => m.by === 'optional')!.from, undefined, name);
    assert.equal(moves(r).find((m) => m.by === 'sameBranch')!.from, 'APPROVED', name);
  }
});

test('notifier and document-pipeline status assignments without record writes have no unread tag or note', async () => {
  const r = await ingest({
    'services.ts': `export class Notifier { send(message: any, next: string) { message.status = next; return smtp.deliver(message); } }
export class DocumentPipeline { processDocument(document: any, next: string) { document.status = next; return render(document); } }
export class Store { async setStatus(id: string, next: string) { return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, next]); } }`,
    'service.ts': `import { Notifier, DocumentPipeline, Store } from './services';
const notifier = new Notifier(); const pipeline = new DocumentPipeline(); const repo = new Store();
export function notify() { return notifier.send({ status: 'DRAFT' }, 'PAID'); }
export function document() { return pipeline.processDocument({ status: 'DRAFT' }, 'PAID'); }
export async function unknown(id: string, next: string) { return repo.setStatus(id, next); }`,
  });
  for (const name of ['notify', 'document']) {
    assert.ok(!gapAt(r, name));
    assert.ok(!r.graph.nodes.find((n) => n.name === name)!.tags.includes('unresolved:status-write'));
    assert.ok(
      r.graph.edges.filter((e) => e.from.endsWith(`::${name}`)).every((e) => !e.resolution?.note?.includes('not read')),
    );
  }
  assert.ok(gapAt(r, 'unknown'), 'a real unread record write still reports the gap');
});

test('review A: repository compare-and-set inside a status branch stays checked', async () => {
  const r = await ingest({
    'repository.ts': `export class Store { updateLink(id: string, from: string, patch: any) {
      return pool.query('UPDATE orders SET status = $3 WHERE id = $1 AND status = $2', [id, from, patch.status]);
    } }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
    export async function activate(existing: any) {
      if (existing.status !== 'APPROVED') { await repo.updateLink(existing.id, existing.status, { status: 'APPROVED' }); }
    }
    function requirePendingLink(link: any) { if (link.status !== 'SUBMITTED') throw new Error('pending only'); return link; }
    export async function approve(link: any) { requirePendingLink(link); await repo.updateLink(link.id, link.status, { status: 'APPROVED' }); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
  for (const name of ['activate', 'approve']) {
    const row = rows.find((t) => t.by.endsWith(`::${name}`))!;
    assert.equal(row.operation, 'update', name);
    assert.equal(row.checked, true, name);
  }
  assert.equal(rows.find((t) => t.by.endsWith('::approve'))!.from, 'SUBMITTED');
});

test('review A: inline compare-and-set reads the written object current status', async () => {
  const r = await ingest({
    'service.ts': `export function pay(o: any) {
    return db.orders.update({id: o.id, status: o.status}, {status: 'PAID'});
  }`,
  });
  assert.equal(r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions[0]!.checked, true);
});

test('review A: positional SQL bindings through a constant array preserve compare-and-set', async () => {
  const r = await ingest({
    'repository.ts': `export class Store { updateLink(id: string, from: string, patch: any) {
      const values = [patch.status, id, from];
      return pool.query('UPDATE orders SET status = ? WHERE id = ? AND status = ?', values);
    } }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
      export function approve(link: any) { return repo.updateLink(link.id, link.status, {status:'APPROVED'}); }`,
  });
  const row = r.graph.nodes
    .find((n) => n.id === 'orders::table::orders')!
    .lifecycle!.transitions.find((t) => t.by.endsWith('::approve'))!;
  assert.equal(row.operation, 'update');
  assert.equal(row.checked, true);
});

test('review C: a foreign table loaded by the same identifier cannot override the written object', async () => {
  const r = await ingest({
    'schema.ts':
      schema +
      `\nexport const accounts = \`CREATE TABLE accounts (id text, status text CHECK (status IN ('APPROVED','PAID')))\`;`,
    'service.ts': `export async function pay(account: any) {
      const order = await db.orders.findByAccount(account.id);
      if (order.status !== 'APPROVED') throw new Error('order only');
      return db.accounts.update({id: account.id}, {status: 'PAID'});
    }`,
  });
  const row = r.graph.nodes.find((n) => n.id === 'orders::table::accounts')!.lifecycle!.transitions[0]!;
  assert.equal(row.from, undefined);
});

test('review D: unresolved record identities and inline SQL preserve an unread prior', async () => {
  const r = await ingest({
    'repository.ts': `export class Store { transition(id: string, patch: any) {
      const q = 'UPDATE orders SET status = $2 WHERE id = $1'; return pool.query(q, [id, patch.status]);
    } }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
    export function opaque(row: any) { return repo.transition(row.id, {status:'PAID'}); }
    export async function pay(id: string) {
    let row = await db.orders.findOne({id});
    if (row.status !== 'APPROVED') throw new Error('approved only');
    return db.orders.update({id}, {status: 'PAID'});
  }
  export function sql() { return pool.query("UPDATE orders SET status = 'PAID' WHERE id = $1", ['order-1']); }
  export async function twoLoads(id: string) {
    const row = await db.orders.findOne({id}); const other = await db.orders.findOne({id});
    if (row.status !== 'APPROVED') throw new Error('approved only');
    return db.orders.update({id}, {status:'PAID'});
  }
  export async function destructured(id: string) {
    const [row] = await db.orders.findMany({id});
    if (row.status !== 'APPROVED') throw new Error('approved only');
    return db.orders.update({id}, {status:'PAID'});
  }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
  for (const name of ['pay', 'sql', 'twoLoads', 'destructured', 'opaque'])
    assert.ok((rows.find((t) => t.by.endsWith(`::${name}`)) as any).unread?.includes('prior'), name);
});

test('review E: an audit insert cannot label a delegated status update as creation', async () => {
  const r = await ingest({
    'repository.ts': `class Inner { update(id: string, patch: any) { return db.orders.update({id}, patch); } }
    export class Store { repo: Inner = new Inner(); async setStatus(id: string, next: string) {
      await db.audit.insert({id}); return this.repo.update(id, {status: next});
    } }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
    export function pay(order: any) { return repo.setStatus(order.id, 'PAID'); }`,
  });
  const row = r.graph.nodes
    .find((n) => n.id === 'orders::table::orders')!
    .lifecycle!.transitions.find((t) => t.by.endsWith('::pay'))!;
  assert.ok(row);
  assert.notEqual(row.operation, 'create');
});

test('review F: ORM and SQL upserts leave the operation unread', async () => {
  const r = await ingest({
    'repository.ts': `export class Store {
      orm(id: string, next: string) { return db.orders.upsert({id}, {status: next}); }
      sql(id: string, next: string) { return pool.query('INSERT INTO orders (id,status) VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status', [id,next]); }
    }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
    export function orm(order: any) { return repo.orm(order.id, 'DRAFT'); }
    export function sql(order: any) { return repo.sql(order.id, 'DRAFT'); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
  for (const name of ['orm', 'sql'])
    assert.equal(rows.find((t) => t.by.endsWith(`::${name}`))!.operation, undefined, name);
});

test('review G: status assignment takes its operation only from a known save', async () => {
  const r = await ingest({
    'service.ts': `class Order {}
    export async function create() { const o = new Order(); o.status = 'DRAFT'; await db.orders.insert(o); }
    export async function save() { const o = new Order(); o.status = 'DRAFT'; await db.orders.upsert(o); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
  assert.equal(rows.find((t) => t.by.endsWith('::create'))!.operation, 'create');
  assert.equal(rows.find((t) => t.by.endsWith('::save'))!.operation, undefined);
});

test('review H: a named helper is checked only when the status controls an unconditional throw', async () => {
  const r = await ingest({
    'service.ts': `function ensureNotified(o: any) { if(o.status === 'APPROVED') notify(o); }
    function guardBoolean(o: any) { if(o.status !== 'APPROVED') return false; return true; }
    function requireOptional(o: any, yes: boolean) { if(o.status !== 'APPROVED') { if(yes) throw new Error('optional'); } }
    function requireApproved(o: any) { if(o.status !== 'APPROVED') throw new Error('required'); return o; }
    export function notifyOnly(o: any) { ensureNotified(o); return db.orders.update({id:o.id},{status:'PAID'}); }
    export function ignored(o: any) { guardBoolean(o); return db.orders.update({id:o.id},{status:'PAID'}); }
    export function optional(o: any) { requireOptional(o, false); return db.orders.update({id:o.id},{status:'PAID'}); }
    export function checked(o: any) { requireApproved(o); return db.orders.update({id:o.id},{status:'PAID'}); }`,
  });
  const rows = r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
  for (const name of ['notifyOnly', 'ignored', 'optional']) {
    const row = rows.find((t) => t.by.endsWith(`::${name}`))!;
    assert.equal(row.checked, undefined, name);
    assert.equal(row.from, undefined, name);
  }
  assert.equal(rows.find((t) => t.by.endsWith('::checked'))!.checked, true);
});

test('review K: multiple implementations retain only checked and operation evidence they agree on', async () => {
  const r = await ingest({
    'repository.ts': `export interface Store { setStatus(id: string, from: string, next: string): unknown }
    export class First implements Store { setStatus(id: string, from: string, next: string) {
      return pool.query('UPDATE orders SET status = $3 WHERE id = $1 AND status = $2', [id,from,next]);
    } }
    export class Second implements Store { setStatus(id: string, from: string, next: string) {
      return pool.query('INSERT INTO orders (id,status) VALUES ($1,$2)', [id,next]);
    } }`,
    'service.ts': `import { Store } from './repository'; export function pay(repo: Store, order: any) { return repo.setStatus(order.id, order.status, 'PAID'); }`,
  });
  const row = r.graph.nodes
    .find((n) => n.id === 'orders::table::orders')!
    .lifecycle!.transitions.find((t) => t.by.endsWith('::pay'))!;
  assert.equal(row.checked, undefined);
  assert.equal(row.operation, undefined);
  assert.ok(row.unread?.includes('prior'));
  assert.ok(row.unread?.includes('operation'));
});

test('dynamic patch SQL in a transaction scope reads the update and compare-and-set', async () => {
  const r = await ingest({
    'repository.ts': `export interface Store { updateLink(id: string, from: string, patch: any): unknown }
      export interface Repositories { orders: Store }
      export class SqlStore implements Store { updateLink(id: string, from: string, patch: any) {
        const sets = Object.keys(patch).map((key, i) => key + ' = $' + (i + 3)).join(', ');
        return pool.query('UPDATE orders SET ' + sets + ' WHERE id = $1 AND status = $2', [id, from, ...Object.values(patch)]);
      } }`,
    'in-memory-store.ts': `import { Store } from './repository';
      export class MemoryStore implements Store { rows = new Map(); updateLink(id: string, from: string, patch: any) {
        const row = this.rows.get(id); if(row.status !== from) throw new Error('changed'); Object.assign(row, patch);
      } }`,
    'service.ts': `import { Repositories } from './repository';
      export function approve(row: any) { return withTx(async (repos: Repositories) => {
        await repos.orders.updateLink(row.id, row.status, {status:'APPROVED'});
      }); }`,
  });
  const row = r.graph.nodes
    .find((n) => n.id === 'orders::table::orders')!
    .lifecycle!.transitions.find((t) => t.by.endsWith('::approve'))!;
  assert.ok(row);
  assert.equal(row.operation, 'update');
  assert.equal(row.checked, true);
  assert.equal(row.unread, undefined);
  assert.ok(!gapAt(r, 'approve'));
});

test('a loaded alias is a prior only when its reader reaches the written table', async () => {
  const r = await ingest({
    'schema.ts':
      schema +
      `\nexport const accounts = \`CREATE TABLE accounts (id text, status text CHECK (status IN ('APPROVED','PAID')))\`;`,
    'repository.ts': `export class Store {
      getOrder(id: string) { return this.listOrders({id})[0]; }
      listOrders(filter: any) { return db.orders.findMany(filter); }
      getAccount(id: string) { return db.accounts.findOne({id}); }
      update(id: string, patch: any) { return db.orders.update({id}, patch); }
    }`,
    'service.ts': `import { Store } from './repository'; const repo = new Store();
      export async function pay(intent: any) { const row = await repo.getOrder(intent.id);
        if(row.status !== 'APPROVED') throw new Error('approved only'); return repo.update(intent.id, {status:'PAID'}); }
      export async function wrong(intent: any) { const row = await repo.getAccount(intent.id);
        if(row.status !== 'APPROVED') throw new Error('account only'); return repo.update(intent.id, {status:'PAID'}); }`,
  });
  assert.equal(moves(r).find((m) => m.by === 'pay')!.from, 'APPROVED');
  assert.equal(moves(r).find((m) => m.by === 'wrong')!.from, undefined);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
import { fileURLToPath } from 'node:url';

const fixture = fileURLToPath(new URL('./fixtures/dynamic-patch/', import.meta.url));
const repository = readFileSync(join(fixture, 'repository.ts'), 'utf8');
const keyBody = repository.split('// begin patch')[1]!.split('// end patch')[0]!.trim();
const entryBody =
  'const entries = Object.entries(patch); const sets = entries.map(([key], i) => `${key} = $${i + 3}`).join(", "); return pool.query(`UPDATE orders SET ${sets} WHERE id = $1 AND status = $2`, [id, from, ...entries.map(([, value]) => value)]);';
async function parse(body: string, extra = '') {
  const root = mkdtempSync(join(tmpdir(), 'dynamic-patch-'));
  try {
    cpSync(fixture, root, { recursive: true });
    writeFileSync(
      join(root, 'repository.ts'),
      repository.replace(keyBody, () => body),
    );
    if (extra) writeFileSync(join(root, 'service.ts'), readFileSync(join(root, 'service.ts'), 'utf8') + '\n' + extra);
    return await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const rows = (r: Awaited<ReturnType<typeof parse>>) =>
  r.graph.nodes.find((n) => n.id === 'orders::table::orders')!.lifecycle!.transitions;
for (const [name, body] of [
  ['keys and matching values', keyBody],
  ['entries and matching values', entryBody],
]) {
  test(`dynamic SQL patch from ${name} reads an update and its compare-and-set`, async () => {
    const r = await parse(body!);
    for (const writer of ['activate', 'approve']) {
      const found = rows(r).filter((t) => t.by.endsWith(`::${writer}`));
      assert.equal(found.length, 1);
      const row = found[0]!;
      assert.equal(row.operation, 'update');
      assert.equal(row.checked, true);
      assert.equal(row.to, 'ACTIVE');
      assert.equal(row.from, writer === 'approve' ? 'PENDING' : undefined);
      assert.equal(row.unread, undefined);
    }
    const calls = r.graph.edges.filter(
      (e) => e.kind === 'calls' && e.from.endsWith('::activate') && e.to.endsWith('::SqlStore.updateOrder'),
    );
    assert.equal(calls.length, 1);
    const other = rows(r).find((t) => t.by.endsWith('::other'))!;
    assert.equal(other.from, undefined);
    assert.equal(other.checked, undefined);
    assert.ok(!r.graph.nodes.find((n) => n.name === 'approve')?.tags.includes('unresolved:status-write'));
  });
}
test('a dynamic patch without an expected-status predicate never claims compare-and-set', async () => {
  const r = await parse(keyBody.replace(' AND status = $2', ''));
  const row = rows(r).find((t) => t.by.endsWith('::activate'))!;
  assert.equal(row.operation, 'update');
  assert.equal(row.checked, undefined);
  assert.equal(row.from, undefined);
});
test('dynamic SQL requires the same patch and correct binding offset; creates retain their kind', async () => {
  for (const [index, body] of [
    keyBody.replace('i + 3', 'i + 2'),
    keyBody.replace('Object.values(patch)', 'Object.values(other)'),
    keyBody.replace("key + ' = $'", "'note = $'"),
  ].entries()) {
    const r = await parse(body);
    const row = rows(r).find((t) => t.by.endsWith('::activate'))!;
    if (index < 2) assert.ok(row, 'an unread offset or values list retains its existing move');
    assert.ok(!row || row.unread?.includes('prior'));
    assert.notEqual(row?.checked, true);
  }
  const r = await parse(
    keyBody,
    `export function create(id: string) { return db.orders.insert({id,status:'DRAFT'}); }
    export function choose(id:string,ready:boolean) { return db.orders.insert({id,status:ready?'PENDING':'DRAFT'}); }`,
  );
  const created = rows(r).filter((t) => t.by.endsWith('::create') || t.by.endsWith('::choose'));
  assert.equal(created.length, 3);
  assert.ok(created.every((t) => t.operation === 'create' && !t.checked));
});

test('only an unconditional status equality in the dynamic update WHERE supplies a prior', async () => {
  for (const where of [
    'id = $1 AND NOT (status = $2)',
    'id = $1 OR status = $2',
    'id = $1 AND other.status = $2',
    'id = $1 AND CASE WHEN status = $2 THEN true ELSE false END',
    "id = $1 AND note = 'AND status = $2 AND'",
  ]) {
    const r = await parse(keyBody.replace('id = $1 AND status = $2', where.replaceAll("'", "\\'")));
    const row = rows(r).find((t) => t.by.endsWith('::activate'))!;
    assert.ok(row, where);
    assert.equal(row.operation, 'update');
    assert.equal(row.checked, undefined);
    assert.equal(row.from, undefined);
  }
  const r = await parse(
    entryBody
      .replace('UPDATE orders SET', 'UPDATE orders AS o SET')
      .replace('AND status = $2', 'AND o.status = $2 RETURNING *'),
  );
  assert.equal(rows(r).find((t) => t.by.endsWith('::activate'))!.checked, true);
});

test('cyclic SQL aliases and shadowed builtins stay unread', async () => {
  for (const body of [
    keyBody
      .replace('const sets =', "const a = b + 'x'; const b = a + 'y'; const sets =")
      .replace("'UPDATE orders SET ' + sets", 'a + sets'),
    keyBody.replace('const sets =', 'const Object = custom; const sets ='),
  ]) {
    const r = await parse(body);
    const row = rows(r).find((t) => t.by.endsWith('::activate'));
    assert.notEqual(row?.checked, true);
    assert.notEqual(row?.operation, 'update');
  }
});

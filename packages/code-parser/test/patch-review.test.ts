import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
const set = `const sets=Object.keys(patch).map((key,i)=>key+' = $'+(i+3)).join(', ');return pool.query('UPDATE orders SET '+sets+' WHERE id=$1 AND status=$2',[id,from,...Object.values(patch)]);`;
async function parse(
  body: string,
  call = `repo.update(row.id,row.status,{status:'ACTIVE'})`,
  extra = '',
  table = 'orders',
) {
  const root = mkdtempSync(join(tmpdir(), 'patch-review-'));
  try {
    writeFileSync(
      join(root, 'schema.ts'),
      `export const ddl=\`CREATE TABLE orders(id text,status text CHECK(status IN ('DRAFT','PENDING','ACTIVE','CANCELLED')));CREATE TABLE notes(id text,note text);CREATE TABLE accounts(id text,status text CHECK(status IN ('PENDING_VERIFICATION','ACTIVE')),sync_status text);\`;`,
    );
    writeFileSync(
      join(root, 'repo.ts'),
      `export class Store{update(id:string,from:string,patch:any){${body}}${extra}}`,
    );
    writeFileSync(
      join(root, 'service.ts'),
      `import{Store}from'./repo';const repo=new Store();export function pay(row:any,patch:any){return ${call};}`,
    );
    const r = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
    return {
      r,
      moves:
        r.graph.nodes
          .find((n) => n.id === `orders::table::${table}`)
          ?.lifecycle?.transitions.filter((t) => t.by.endsWith('::pay')) ?? [],
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const gap = (r: Awaited<ReturnType<typeof parse>>['r']) =>
  r.graph.nodes.find((n) => n.name === 'pay')?.tags.includes('unresolved:status-write');
test('review 1: destructured rest and nested objects cannot masquerade as the entire patch; delete invalidates it', async () => {
  for (const body of [
    set
      .replace('const sets=', `const {status,...fields}=patch;const sets=`)
      .replaceAll('Object.keys(patch)', 'Object.keys(fields)')
      .replaceAll('Object.values(patch)', 'Object.values(fields)'),
    set
      .replace('const sets=', `const {changes}=patch;const sets=`)
      .replaceAll('Object.keys(patch)', 'Object.keys(changes)')
      .replaceAll('Object.values(patch)', 'Object.values(changes)'),
    'delete patch.status;' + set,
  ]) {
    const { r, moves } = await parse(
      body,
      `repo.update(row.id,row.status,{status:'PENDING',changes:{status:'ACTIVE'}})`,
    );
    assert.ok(!moves.some((t) => t.checked || t.operation === 'update'));
    assert.ok(gap(r) || !moves.length);
  }
  const { moves } = await parse(set);
  assert.equal(moves[0]?.checked, true);
});
test('review 2: casts are compare-and-set; unread status predicates never become not checked', async () => {
  const cast = await parse(set.replace('status=$2', 'status=$2::order_status'));
  assert.equal(cast.moves[0]?.checked, true);
  for (const predicate of [
    '$2=status',
    'status=ANY($2)',
    "status=\\'PENDING\\'",
    'NOT (deleted AND status=$2)',
    'status=$2 OR deleted',
  ]) {
    const { moves } = await parse(set.replace('status=$2', predicate));
    assert.ok(moves[0]?.unread?.includes('prior'), predicate);
    assert.notEqual(moves[0]?.checked, true, predicate);
  }
  const noPredicate = await parse(set.replace(' AND status=$2', ''));
  assert.ok(!noPredicate.moves[0]?.unread?.includes('prior'));
});
test('review 4: spreads and computed patches report an unread status write on a status table', async () => {
  for (const patch of ['{...patch}', "{[row.field]:'ACTIVE'}", "{...(row.ok?{status:'ACTIVE'}:{})}"]) {
    const { r } = await parse(set, `repo.update(row.id,row.status,${patch})`);
    assert.ok(gap(r), patch);
  }
});
test('review 5: unresolved patches on tables without a status column do not invent status gaps', async () => {
  const { r, moves } = await parse(
    set.replace('UPDATE orders', 'UPDATE notes'),
    `repo.update(row.id,row.status,patch)`,
    '',
    'notes',
  );
  assert.equal(moves.length, 0);
  assert.ok(!gap(r));
});
const actual = `return pool.query(\`UPDATE orders SET status=COALESCE($2,status), linked_via=COALESCE($3,linked_via), order_id=CASE WHEN $4 THEN $5::uuid ELSE order_id END WHERE id=$1 AND status=$6 RETURNING *\`,[id,patch.status??null,patch.linkedVia??null,patch.orderId!==undefined,patch.orderId??null,from]);`;
test('corrected issue shape: COALESCE with nullish patch values reads update/CAS, omits absent status', async () => {
  const { r, moves } = await parse(actual);
  assert.equal(moves[0]?.operation, 'update');
  assert.equal(moves[0]?.checked, true);
  assert.equal(moves[0]?.to, 'ACTIVE');
  assert.equal(moves[0]?.unread, undefined);
  assert.ok(!gap(r));
  const absent = await parse(actual, `repo.update(row.id,row.status,{linkedVia:'manual'})`);
  assert.equal(absent.moves.length, 0);
  assert.ok(!gap(absent.r));
  const other = await parse(actual.replace('COALESCE($2,status)', 'COALESCE($2,other_status)'));
  assert.ok(other.moves[0]?.unread?.includes('prior'));
  assert.notEqual(other.moves[0]?.operation, 'update');
});
test('corrected issue shape: INSERT nullish status chooses the caller or default and never sync_status', async () => {
  const extra = `create(input:any){return pool.query(\`INSERT INTO accounts(id,name,status,sync_status)VALUES($1,$2,$3,'PENDING')\`,[input.id??randomUUID(),input.name,input.status??'PENDING_VERIFICATION']);}`;
  for (const [input, want] of [
    ["{id:'a',name:'A',status:'ACTIVE'}", 'ACTIVE'],
    ["{id:'a',name:'A'}", 'PENDING_VERIFICATION'],
    ["{id:'a',name:'A',status:null}", 'PENDING_VERIFICATION'],
    ["{id:'a',name:'A',status:undefined}", 'PENDING_VERIFICATION'],
  ]) {
    const { moves } = await parse(actual, `repo.create(${input})`, extra, 'accounts');
    assert.equal(moves.length, 1);
    assert.equal(moves[0]?.to, want);
    assert.equal(moves[0]?.operation, 'create');
    assert.equal(moves[0]?.unread, undefined);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
const root = fileURLToPath(new URL('./fixtures/function-values-review/', import.meta.url));
const parsed = createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
const links = async (from: string, to: string, kind: string) =>
  (await parsed).graph.edges.filter((e) => e.kind === kind && e.from.endsWith(`::${from}`) && e.to.endsWith(`::${to}`));

test('review 1: module calls never mint a node; existing modules keep both call occurrences', async () => {
  const g = (await parsed).graph;
  for (const path of ['bare.ts', 'orders.stories.tsx'])
    assert.ok(!g.nodes.some((n) => n.kind === 'module' && n.loc?.path === path), path);
  assert.ok(!g.nodes.some((n) => n.kind === 'table' && n.name === 'unseen'));
  const module = g.nodes.find((n) => n.kind === 'module' && n.loc?.path === 'existing.ts');
  assert.ok(module);
  const edges = g.edges.filter((e) => e.kind === 'calls' && e.from === module.id && e.to.endsWith('::f'));
  assert.equal(edges.length, 1);
  assert.deepEqual(edges[0]!.occurrences?.map((o) => o.loc.line).sort(), [3, 4]);
});
test('review 4: plain exports and barrels add no use; real aliases do', async () => {
  const g = (await parsed).graph;
  assert.ok(
    !g.edges.some((e) => e.kind === 'references' && (e.to.endsWith('::plain') || e.from.includes('module::barrel.ts'))),
  );
  for (const to of ['aliased', 'defaulted', 'assigned'])
    assert.ok(
      g.edges.some((e) => e.kind === 'references' && e.to.endsWith(`::${to}`)),
      to,
    );
});
test('review 6: consumed route registration arguments remain route calls, not references', async () => {
  const g = (await parsed).graph;
  assert.ok(
    g.edges.some((e) => e.kind === 'calls' && e.from.includes('route::GET /orders') && e.to.endsWith('::list')),
  );
  assert.ok(!g.edges.some((e) => e.kind === 'references' && /::(?:list|requireAuth)$/.test(e.to)));
});
test('review 7: recursive callbacks have no self edge, while other callbacks keep their call', async () => {
  const g = (await parsed).graph;
  assert.ok(!g.edges.some((e) => ['calls', 'references'].includes(e.kind) && e.from === e.to));
  assert.equal((await links('control', 'save', 'calls')).length, 1);
});
test('review 8: known custom and imported receivers reference their callbacks; arrays and promises call them', async () => {
  for (const from of ['classFind', 'objectFilter', 'importedThen', 'externalThen']) {
    assert.equal((await links(from, 'save', 'calls')).length, 0, from);
    assert.equal((await links(from, 'save', 'references')).length, 1, from);
  }
  assert.equal((await links('templateMethod', 'Orders.format', 'calls')).length, 1);
  for (const from of ['arrayControl', 'promiseControl', 'importedArrayControl']) {
    assert.equal((await links(from, 'save', 'calls')).length, 1, from);
    assert.equal((await links(from, 'save', 'references')).length, 0, from);
  }
});
test('review 10: a local enum shadows an imported function', async () => {
  for (const kind of ['calls', 'references']) assert.equal((await links('enumShadow', 'save', kind)).length, 0);
});

test('review 8: adjacent custom and native callbacks are classified by their own call span', async () => {
  assert.equal((await links('sameLine', 'save', 'references')).length, 1);
  assert.equal((await links('sameLine', 'format', 'calls')).length, 1);
  assert.equal((await links('sameLine', 'format', 'references')).length, 0);
});

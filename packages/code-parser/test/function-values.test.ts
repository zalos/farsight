import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
const root = fileURLToPath(new URL('./fixtures/function-values/', import.meta.url));
const parsed = createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
const edges = async (from: string, to: string, kind: string) =>
  (await parsed).graph.edges.filter((e) => e.kind === kind && e.from.endsWith(`::${from}`) && e.to.endsWith(`::${to}`));
test('calls inside plain, tagged and nested template substitutions are recorded', async () => {
  for (const from of ['plain', 'tagged', 'nested'])
    assert.equal((await edges(from, 'formatOrder', 'calls')).length, 1, from);
});
test('known functions passed to immediate callback methods keep resolved call evidence', async () => {
  for (const [from, method, to] of [
    ['mapOrders', 'map', 'formatOrder'],
    ['filterOrders', 'filter', 'allowOrder'],
    ['eachOrder', 'forEach', 'saveOrder'],
    ['someOrders', 'some', 'allowOrder'],
    ['everyOrder', 'every', 'allowOrder'],
    ['findOrder', 'find', 'allowOrder'],
    ['reduceOrders', 'reduce', 'saveOrder'],
    ['sortOrders', 'sort', 'compareOrders'],
    ['thenOrder', 'then', 'saveOrder'],
    ['catchOrder', 'catch', 'saveOrder'],
    ['finallyOrder', 'finally', 'saveOrder'],
    ['flatOrders', 'flatMap', 'saveOrder'],
  ]) {
    const link = await edges(from, to, 'calls');
    assert.equal(link.length, 1, from);
    assert.equal(link[0]?.resolution?.technique, 'static-import');
    assert.ok(link[0]?.resolution?.note?.includes(`passed to ${method}`), from);
    assert.equal((await edges(from, to, 'references')).length, 0, from);
  }
});
test('other function values are references, including exports and JSX event handlers', async () => {
  for (const from of ['registerOrder', 'objectValue', 'arrayValue', 'assignValue', 'SaveButton'])
    assert.equal((await edges(from, 'saveOrder', 'references')).length, 1, from);
  const g = (await parsed).graph,
    module = g.nodes.find((n) => n.kind === 'module' && n.loc?.path === 'usage.tsx');
  assert.ok(module);
  assert.ok(g.edges.some((e) => e.kind === 'references' && e.from === module.id && e.to.endsWith('::saveOrder')));
});
test('comments, strings, type-only uses and shadowed imports do not mint function uses; existing calls are not references', async () => {
  for (const from of ['shadow', 'localShadow'])
    for (const kind of ['calls', 'references']) assert.equal((await edges(from, 'formatOrder', kind)).length, 0, from);
  const g = (await parsed).graph;
  for (const target of ['onlyType', 'onlyText'])
    assert.ok(!g.edges.some((e) => ['calls', 'references'].includes(e.kind) && e.to.endsWith(`::${target}`)), target);
  assert.equal((await edges('direct', 'saveOrder', 'calls')).length, 1);
  assert.equal((await edges('direct', 'saveOrder', 'references')).length, 0);
});

test('namespace barrels, default imports and module templates resolve to their declared functions', async () => {
  assert.equal((await edges('namespaceTemplate', 'formatOrder', 'calls')).length, 1);
  assert.equal((await edges('defaultCallback', 'defaultFormat', 'calls')).length, 1);
  const g = (await parsed).graph;
  const module = g.nodes.find((n) => n.kind === 'module' && n.loc?.path === 'usage.tsx');
  assert.ok(g.edges.some((e) => e.kind === 'calls' && e.from === module?.id && e.to.endsWith('::formatOrder')));
  assert.equal((await edges('inner', 'formatOrder', 'calls')).length, 1);
  assert.equal((await edges('nestedOwner', 'formatOrder', 'calls')).length, 0);
});
test('callback positions run only the callback argument; separate call and registration uses are both retained', async () => {
  for (const from of ['contextValue', 'initialValue']) {
    assert.equal((await edges(from, 'formatOrder', 'calls')).length, 1);
    assert.equal((await edges(from, 'saveOrder', 'calls')).length, 0);
    assert.equal((await edges(from, 'saveOrder', 'references')).length, 1);
  }
  assert.equal((await edges('rejectedCallback', 'allowOrder', 'calls')).length, 1);
  for (const kind of ['calls', 'references'])
    assert.equal((await edges('callAndRegister', 'saveOrder', kind)).length, 1);
});
test('reassigned function bindings, type-only barrels and destructured shadowing are not guessed', async () => {
  for (const [from, to] of [
    ['reassigned', 'callback'],
    ['typeBarrel', 'onlyTypeBarrel'],
    ['destructuredShadow', 'formatOrder'],
  ])
    for (const kind of ['calls', 'references']) assert.equal((await edges(from, to, kind)).length, 0, from);
});

test('a function value without an existing source node does not create a module or reference', async () => {
  const g = (await parsed).graph;
  assert.ok(!g.nodes.some((n) => n.loc?.path === 'module-values.ts'));
  assert.ok(!g.edges.some((e) => e.kind === 'references' && e.from.includes('module-values.ts')));
});

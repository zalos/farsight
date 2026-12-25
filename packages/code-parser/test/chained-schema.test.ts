import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
const root = fileURLToPath(new URL('./fixtures/chained-schema', import.meta.url));
const parse = () => createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'contacts' });

test('exported multiline and chained schemas, plus known-schema extensions, validate named routes through a barrel and wrapper', async () => {
  const { graph: g } = await parse();
  for (const [name, path] of [
    ['contactUpdate', 'contact'],
    ['attach', 'attach'],
    ['extended', 'extended'],
    ['code', 'code'],
  ]) {
    const rule = g.nodes.find((n) => n.kind === 'rule' && n.name === name);
    assert.ok(rule, `${name} has a rule`);
    assert.ok(
      g.edges.some((e) => e.kind === 'validates' && e.from === rule.id && e.to === `contacts::route::POST /${path}`),
      `${name} validates its route`,
    );
  }
  assert.ok(!g.nodes.some((n) => n.kind === 'rule' && ['query', 'unusedSchema'].includes(n.name)));
  assert.ok(!g.nodes.some((n) => n.kind === 'rule' && n.loc?.path === 'barrel.ts'));
});

test('a response output parameter keeps request validation; reading a response body stays outside input gates', async () => {
  const { graph: g } = await parse();
  const edges = g.edges.filter((e) => e.kind === 'validates' && e.from.endsWith('::fieldEdits'));
  for (const path of ['response', 'plain'])
    assert.ok(
      edges.some((e) => e.to === `contacts::route::POST /${path}`),
      `${path} validates input`,
    );
  assert.ok(!edges.some((e) => e.to.endsWith('::toProblem') || e.to.endsWith('::toProblemAlias')));
  assert.ok(edges.some((e) => e.to.endsWith('::responseSibling')));
  const node = g.nodes.find((n) => n.name === 'fieldEdits' && n.kind === 'rule')!;
  assert.equal(node.signature, 'z.object({ label: z.string() })');
  assert.equal(node.loc?.line, 11);
});

const reviewRoot = fileURLToPath(new URL('./fixtures/schema-review', import.meta.url));
const review = () =>
  createParser({ adapters: [tsJsAdapter] }).parseRepository({ root: reviewRoot, sourceId: 'orders' });

test('schema candidates leave namespace and bare Drizzle table factories intact', async () => {
  const { graph: g } = await review();
  for (const name of ['users', 'notes', 'orders'])
    assert.ok(
      g.nodes.some((n) => n.id === `orders::table::${name}`),
      name,
    );
});

test('a response parameter allows validation only when the argument traces to a caller parameter', async () => {
  const { graph: g } = await review();
  const edges = g.edges.filter((e) => e.kind === 'validates' && e.from === 'orders::schemas.ts::S');
  for (const name of [
    'responseCatch',
    'responseLet',
    'responseText',
    'responseClone',
    'responseThen',
    'responseDestructure',
    'responseHelper',
    'responseUnion',
    'configCall',
    'configEnv',
    'fetched',
    'fetchThen',
    'axiosData',
    'axiosCall',
  ]) {
    assert.ok(!edges.some((e) => e.to === `orders::response.ts::${name}`), name);
    assert.ok(!edges.some((e) => e.to === `orders::route::POST /${name}`), `${name} route`);
  }
  for (const name of ['sibling', 'wrapped', 'requestLet', 'requestDestructure', 'requestThen', 'noResponseControl']) {
    assert.ok(
      edges.some((e) => e.to === `orders::response.ts::${name}`),
      name,
    );
    assert.ok(
      edges.some((e) => e.to === `orders::route::POST /${name}`),
      `${name} route`,
    );
  }
});

test('schema consumers and value reads anywhere on the receiver spine create no rule', async () => {
  const { graph: g } = await review();
  for (const name of [
    'rootConsumer',
    'baseConsumer',
    'optionsValue',
    'shapePredicate',
    'describedPredicate',
    'nullablePredicate',
    'asyncConsumer',
    'enumValue',
  ])
    assert.ok(!g.nodes.some((n) => n.kind === 'rule' && n.name === name), name);
  assert.ok(g.nodes.some((n) => n.kind === 'rule' && n.name === 'extended'));
  assert.ok(g.nodes.some((n) => n.kind === 'rule' && n.name === 'EnumSchema'));
});

test('default exports, assertion wrappers and parsed local chains are rules while an unused local chain is absent', async () => {
  const { graph: g } = await review();
  for (const name of ['DefaultOnly', 'asserted', 'localChain', 'localSingle', 'Inside'])
    assert.ok(
      g.nodes.some((n) => n.kind === 'rule' && n.name === name),
      name,
    );
  assert.ok(!g.nodes.some((n) => n.kind === 'rule' && n.name === 'unusedChain'));
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'validates' && e.from === 'orders::schemas.ts::Inside' && e.to === 'orders::schemas.ts::checkInside',
    ),
  );
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'validates' &&
        e.from === 'orders::schemas.ts::localChain' &&
        e.to === 'orders::schemas.ts::checkLocal',
    ),
  );
});

test('async parse consumers validate the same handler and inline route shapes', async () => {
  const { graph: g } = await review();
  for (const name of ['parsedAsync', 'safeAsync', 'inlineAsync'])
    assert.ok(
      g.edges.some(
        (e) => e.kind === 'validates' && e.from === 'orders::schemas.ts::S' && e.to === `orders::route::POST /${name}`,
      ),
      name,
    );
});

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

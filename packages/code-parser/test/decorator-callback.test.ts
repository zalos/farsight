import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
const root = fileURLToPath(new URL('./fixtures/decorator-callback', import.meta.url));
const parse = () => createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });

test('a decorator factory callback belongs to its exported const function node', async () => {
  const { graph: g } = await parse();
  const dec = g.nodes.find((n) => n.name === 'CurrentUser');
  assert.ok(dec);
  assert.equal(dec.kind, 'function');
  assert.equal(dec.loc?.path, 'decorators.ts');
  assert.equal(dec.loc?.line, 3);
  assert.ok(g.edges.some((e) => e.kind === 'calls' && e.from === dec.id && e.to.endsWith('auth.ts::readUser')));
  assert.ok(!g.nodes.some((n) => n.name === 'NoCallback' || n.name === 'Ordinary'));
  assert.ok(g.nodes.some((n) => n.name === 'Roles' && n.kind === 'function'));
});

test('a repository parameter decorator is a resolved call before the method body; library parameters create no call', async () => {
  const { graph: g } = await parse();
  const edge = g.edges.find(
    (e) =>
      e.kind === 'calls' &&
      e.from.endsWith('controller.ts::OrdersController.one') &&
      e.to.endsWith('decorators.ts::CurrentUser'),
  );
  assert.ok(edge);
  assert.equal(edge.resolution?.status, 'resolved');
  assert.equal(edge.resolution?.technique, 'annotation-scan');
  assert.match(edge.resolution?.note ?? '', /parameter decorator.*before.*body/i);
  const body = g.edges.find((e) => e.kind === 'calls' && e.from === edge.from && e.to.endsWith('::renderOrder'))!;
  assert.ok(Number(edge.meta?.line) < Number(body.meta?.line));
  assert.ok(!g.edges.some((e) => e.meta?.via === 'parameter-decorator' && /::(?:Param|Body)$/.test(e.to)));
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'guards' &&
        e.to === 'orders::route::GET /orders/:param' &&
        g.nodes.find((n) => n.id === e.from)?.name === 'UseGuards: RolesGuard',
    ),
  );
});

test('an annotated parameter decorator is both a guard and a call', async () => {
  const { graph: g } = await parse();
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'guards' &&
        e.from.endsWith('decorators.ts::RequireActive') &&
        e.to.endsWith('controller.ts::OrdersController.one'),
    ),
  );
});

test('a local factory parameter shadowing the library import creates no decorator node', async () => {
  const { graph: g } = await parse();
  assert.ok(!g.nodes.some((n) => n.name === 'Internal'));
  assert.ok(
    g.edges.some(
      (e) => e.kind === 'calls' && e.from.endsWith('decorators.ts::ownFactory') && e.to.endsWith('auth.ts::readUser'),
    ),
  );
});

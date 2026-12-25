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

test('an ordinary annotated parameter factory is referenced without a request-time gate', async () => {
  const { graph: g } = await parse();
  const from = 'orders::controller.ts::OrdersController.one';
  const to = 'orders::decorators.ts::RequireActive';
  assert.ok(g.edges.some((e) => e.kind === 'references' && e.from === from && e.to === to));
  assert.ok(!g.edges.some((e) => e.kind === 'calls' && e.from === from && e.to === to));
  assert.ok(!g.edges.some((e) => e.kind === 'guards' && e.from === to && e.to === from));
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

test('parameter decorator arguments retain function references just like method decorators', async () => {
  const { graph: g } = await parse();
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'references' &&
        e.from.endsWith('::ReviewController.arguments') &&
        e.to.endsWith('review.ts::parseId'),
    ),
  );
  assert.ok(
    !g.edges.some(
      (e) =>
        e.kind === 'calls' && e.from.endsWith('::ReviewController.arguments') && e.to.endsWith('review.ts::parseId'),
    ),
  );
});

test('non-request decorator factories are references in controllers and ordinary classes', async () => {
  const { graph: g } = await parse();
  for (const method of ['ReviewController.factory', 'PlainService.log']) {
    const from = `orders::controller.ts::${method}`,
      to = 'orders::review.ts::InjectLogger';
    assert.ok(g.edges.some((e) => e.kind === 'references' && e.from === from && e.to === to));
    assert.ok(!g.edges.some((e) => e.kind === 'calls' && e.from === from && e.to === to));
  }
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'references' &&
        e.from.endsWith('::ReviewController.factory') &&
        e.to.endsWith('other.ts::CurrentUser'),
    ),
  );
  assert.ok(
    !g.edges.some(
      (e) =>
        e.kind === 'calls' &&
        e.from.endsWith('::ReviewController.factory') &&
        e.to.endsWith('decorators.ts::CurrentUser'),
    ),
  );
});

test('a linked parameter callback mirrors a directly called guard to its method and route once', async () => {
  const { graph: g } = await parse();
  for (const to of ['orders::controller.ts::ReviewController.direct', 'orders::route::GET /review/direct'])
    assert.equal(
      g.edges.filter((e) => e.kind === 'guards' && e.from.endsWith('auth.ts::requireSignedIn') && e.to === to).length,
      1,
    );
  assert.ok(
    !g.edges.some(
      (e) =>
        e.kind === 'guards' &&
        e.from.endsWith('auth.ts::requireSignedIn') &&
        e.to === 'orders::route::GET /orders/:param',
    ),
  );
});

test('cast, named, returned and default-exported Nest callbacks are request-time calls', async () => {
  const { graph: g } = await parse();
  const from = 'orders::controller.ts::ReviewController.forms';
  assert.ok(
    g.edges.some(
      (e) =>
        e.kind === 'imports' &&
        e.from.endsWith('review.ts::FunctionUser') &&
        e.to.endsWith('::package::@nestjs/common'),
    ),
  );
  assert.ok(g.edges.some((e) => e.kind === 'references' && e.to.endsWith('review.ts::namedUser')));
  for (const suffix of [
    'review.ts::CastUser',
    'review.ts::NamedUser',
    'review.ts::FunctionUser',
    'default.ts::default',
  ]) {
    const n = g.nodes.find((n) => n.id.endsWith(suffix));
    assert.ok(n, suffix);
    assert.ok(
      g.edges.some((e) => e.kind === 'calls' && e.from === from && e.to === n.id),
      suffix,
    );
    assert.ok(
      g.edges.some((e) => e.kind === 'guards' && e.from.endsWith('auth.ts::requireSignedIn') && e.to === n.id),
      suffix,
    );
  }
});

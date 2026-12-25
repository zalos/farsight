import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ingestRepo } from '../dist/index.js';
import { buildIndex, journey } from '@farsight/core';

test('a handler journey runs its parameter decorator before its body and meets the callback guard', async () => {
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/decorator-callback', import.meta.url));
  const g = await ingestRepo(root, { repoName: 'orders', openapi: false, stories: false });
  const j = journey(buildIndex(g.nodes, g.edges), 'orders::route::GET /orders/:param');
  const dec = j.steps.find((s) => s.nodeId.endsWith('::CurrentUser')),
    body = j.steps.find((s) => s.nodeId.endsWith('::renderOrder'));
  assert.ok(dec);
  assert.ok(body);
  assert.ok(dec.order < body.order);
  assert.ok(j.steps.some((s) => s.nodeId.endsWith('::readUser')));
  assert.ok(j.steps.some((s) => s.gates.some((g) => g.id.endsWith('::requireSignedIn'))));
});

test('a check-only parameter callback guards the route without printing a second guard step', async () => {
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/decorator-callback', import.meta.url));
  const g = await ingestRepo(root, { repoName: 'orders', openapi: false, stories: false });
  const route = 'orders::route::GET /review/admin';
  const j = journey(buildIndex(g.nodes, g.edges), route);
  assert.ok(j.steps.some((s) => s.gates.some((gate) => gate.id.endsWith('review.ts::AdminUser'))));
  assert.ok(!j.steps.some((s) => s.nodeId.endsWith('review.ts::AdminUser')));
});

test('a class-time factory never enters a request journey', async () => {
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/decorator-callback', import.meta.url));
  const g = await ingestRepo(root, { repoName: 'orders', openapi: false, stories: false });
  const j = journey(buildIndex(g.nodes, g.edges), 'orders::route::GET /review/factory');
  assert.ok(!j.steps.some((s) => /::(?:InjectLogger|registerMeta)$/.test(s.nodeId)));
});

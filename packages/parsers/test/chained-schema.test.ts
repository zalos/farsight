import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ingestRepo } from '../dist/index.js';

test('chained schema and response-output handlers satisfy their body contracts', async () => {
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/chained-schema', import.meta.url));
  const g = await ingestRepo(root, { repoName: 'contacts', stories: false });
  const routes = g.nodes.filter((n) => n.kind === 'route' && n.contract?.spec);
  assert.equal(routes.length, 6);
  assert.deepEqual(
    routes.flatMap((n) => (n.contract?.drift ?? []).filter((d) => d.kind === 'body-unvalidated').map(() => n.name)),
    [],
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, roleTable, roleTableLines, ask } from '../dist/index.js';
import { fileURLToPath } from 'node:url';

test('roles and who-may list only the approver read through the handler constant', async () => {
  const { createParser } = await import(new URL('../../code-parser/dist/index.js', import.meta.url).href);
  const { tsJsAdapter } = await import(new URL('../../code-parser/dist/tsjs.js', import.meta.url).href);
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/role-action/', import.meta.url));
  const r = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  const index = buildIndex(r.graph.nodes, r.graph.edges);
  const table = roleTable(index, { action: 'approveOrder' });
  assert.deepEqual(table.roles, ['app.approver']);
  assert.match(roleTableLines(table).join('\n'), /read through.*APPROVER_ROLES/);
  const all = roleTable(index);
  assert.deepEqual(all.roles, ['app.approver']);
  assert.ok(all.rows.some((r) => r.action.name === 'unreadOrder' && !r.rolesRead));
  const answer = ask(index, 'Who may approve an order?');
  assert.equal(answer.shape, 'who');
  assert.match(JSON.stringify(answer.lead), /app.approver/);
  assert.ok(!answer.lead.some((c) => /app.admin/.test(c.text)));
});

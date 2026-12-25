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

test('partly read lists retain evidence without presenting a complete who-may grant', () => {
  const guard = { id: 'orders::auth.ts::requireRole', kind: 'guard' as const, name: 'requireRole', tags: [] };
  const action = {
    id: 'orders::route::POST /orders/approve',
    kind: 'route' as const,
    name: 'POST /orders/approve',
    tags: [],
  };
  const index = buildIndex(
    [guard, action],
    [
      {
        id: 'g',
        kind: 'guards',
        from: guard.id,
        to: action.id,
        meta: { requires: '', requiresKnown: 'app.admin', requiresUnread: true },
      },
    ],
  );
  const row = roleTable(index).rows[0]!;
  assert.equal(row.rolesRead, false);
  assert.deepEqual(row.roles, []);
  assert.deepEqual(row.knownRoles, ['app.admin']);
  const text = roleTableLines(roleTable(index)).join('\n');
  assert.match(text, /roles not read/);
  assert.match(text, /Some checks name app.admin/);
  assert.ok(!ask(index, 'Who may approve an order?').lead.some((c) => c.text.includes('app.admin')));
});

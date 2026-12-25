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

test('additional unconditional and conditional checks print separately from the may list', () => {
  const guard = { id: 'orders::auth.ts::requireRole', kind: 'guard' as const, name: 'requireRole', tags: [] };
  const action = {
    id: 'orders::route::POST /orders/approve',
    kind: 'route' as const,
    name: 'POST /orders/approve',
    tags: [],
  };
  const checks = [
    { roles: ['app.reviewer'], rolesRead: true },
    { roles: ['app.admin'], rolesRead: true, when: 'body.activate' },
  ];
  const index = buildIndex(
    [guard, action],
    [
      {
        id: 'g',
        kind: 'guards',
        from: guard.id,
        to: action.id,
        meta: { requires: 'app.viewer', requiresChecks: JSON.stringify(checks) },
      },
    ],
  );
  const table = roleTable(index);
  assert.deepEqual(table.rows[0]?.roles, ['app.viewer']);
  assert.deepEqual(table.rows[0]?.checks, checks);
  const text = roleTableLines(table).join('\n');
  assert.match(text, /may: app.viewer/);
  assert.match(text, /and also: app.reviewer/);
  assert.match(text, /in one case also: app.admin \(when body.activate\)/);
  assert.ok(!roleTableLines(table, { business: true }).join('\n').includes('body.activate'));
  const answer = ask(index, 'Who may approve an order?');
  assert.equal(answer.lead.find((c) => c.key === 'ask.who.head')?.vars.roles, 'app.viewer');
  assert.ok(answer.lead.some((c) => c.key === 'roles.andAlso' && c.vars.roles === 'app.reviewer'));
  assert.ok(answer.lead.some((c) => c.key === 'roles.caseWhen' && c.vars.roles === 'app.admin'));
});

test('the separate-check fixture prints conditional, additional and if/else cases without a factory action', async () => {
  const { createParser } = await import(new URL('../../code-parser/dist/index.js', import.meta.url).href);
  const { tsJsAdapter } = await import(new URL('../../code-parser/dist/tsjs.js', import.meta.url).href);
  const root = fileURLToPath(new URL('../../code-parser/test/fixtures/role-cases/', import.meta.url));
  const r = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  const table = roleTable(buildIndex(r.graph.nodes, r.graph.edges));
  assert.ok(!table.rows.some((r) => r.action.name === 'orderHandlers'));
  const review = table.rows.find((r) => r.action.name === 'reviewOrder')!;
  assert.deepEqual(review.roles, ['app.reviewer']);
  assert.deepEqual(review.checks?.[0]?.roles, ['app.approver']);
  const lines = roleTableLines(table).join('\n');
  assert.match(lines, /may: app.reviewer/);
  assert.match(lines, /and also: app.approver/);
  assert.match(lines, /in one case also: app.approver \(when body.activate\)/);
  assert.match(lines, /in one case also: app.reviewer \(when not \(body.activate\)\)/);
});

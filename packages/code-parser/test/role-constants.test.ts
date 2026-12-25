import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';

const fixture = fileURLToPath(new URL('./fixtures/role-action/', import.meta.url));
async function parse(extra: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'role-constants-'));
  try {
    cpSync(fixture, root, { recursive: true });
    for (const [name, source] of Object.entries(extra)) writeFileSync(join(root, name), source);
    return await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const grants = (r: Awaited<ReturnType<typeof parse>>, name: string) =>
  r.graph.edges.filter(
    (e) => e.kind === 'guards' && e.to.endsWith(`::${name}`) && typeof e.meta?.requires === 'string',
  );

test('role lists resolve object members and two aliases across libraries and barrels', async () => {
  const r = await parse();
  for (const name of ['approveOrder', 'approveDirect']) {
    assert.equal(grants(r, name)[0]?.meta?.requires, 'app.approver');
    assert.ok(!grants(r, name).some((e) => String(e.meta?.requires).includes('app.admin')));
  }
  assert.match(
    String(grants(r, 'approveOrder')[0]?.meta?.requiresVia),
    /APPROVER_ROLES.*ORDER_ROLES.*OPS_ACTION_ROLES/,
  );
});

test('non-role guard arguments and unused constant arrays do not name roles', async () => {
  const r = await parse();
  assert.equal(grants(r, 'sortOrders').length, 0);
  const values = r.graph.edges.filter((e) => e.kind === 'guards').map((e) => String(e.meta?.requires ?? ''));
  assert.ok(!values.some((v) => /\bid\b|\bstatus\b|\btotal\b/.test(v)));
});

test('unresolvable role lists stay visible as roles not read without borrowing another constant', async () => {
  const r = await parse();
  assert.equal(grants(r, 'unreadOrder').length, 1);
  assert.equal(grants(r, 'unreadOrder')[0]!.meta!.requires, '');
});

test('refusing role comparisons resolve constants; non-refusing and conditional comparisons grant nothing', async () => {
  const r = await parse({
    'comparisons.ts': `import { ROLES } from './libs/schemas';
    export function admin(principal: any) { if (principal.role !== ROLES.admin) throw new Error('forbidden'); }
    export function approve(principal: any) { if (!principal.roles.includes(ROLES.approver)) return {status:403}; }
    export function branch(principal: any) { if(principal.role === ROLES.admin) notify(principal); }
    export function includesOnly(roles: string[]) { roles.includes(ROLES.approver); }
    export function conditional(principal: any, enforce: boolean) { if(enforce && principal.role !== ROLES.admin) throw new Error('forbidden'); }
    export function artifact(item: any) { if(item.role !== ROLES.admin) throw new Error('invalid artifact'); }
    export function stages(model: any) { const role = model.stage; if(role.role !== ROLES.admin) throw new Error('invalid stage'); }
    export function denied(principal: any) { if(principal.role === ROLES.admin) throw new Error('forbidden'); }
  `,
  });
  assert.equal(grants(r, 'admin')[0]?.meta?.requires, 'app.admin');
  assert.equal(grants(r, 'approve')[0]?.meta?.requires, 'app.approver');
  for (const name of ['branch', 'includesOnly', 'artifact', 'stages']) assert.equal(grants(r, name).length, 0, name);
  for (const name of ['conditional', 'denied']) assert.ok(!grants(r, name).some((e) => e.meta?.requires), name);
});

test('constant role reads respect local shadowing, alias bounds, namespaces and barrel ambiguity', async () => {
  const r = await parse({
    'scope.ts': `import * as schema from './libs/schemas'; import {requireRole} from './libs/auth';
      const OBJECT = schema.OPS_ACTION_ROLES; const ONE = OBJECT.approve; const TOO_FAR = ONE;
      export function namespace(p: any) { requireRole(p, schema.OPS_ACTION_ROLES.approve); }
      export function objectAlias(p: any) { requireRole(p, OBJECT.approve); }
      export function local(p: any) { const LOCAL = schema.OPS_ACTION_ROLES.approve; requireRole(p, LOCAL); }
      export function bounded(p: any) { requireRole(p, TOO_FAR); }
      export function shadow(p: any, ONE: string[]) { requireRole(p, ONE); }
      const CYCLE_A = CYCLE_B; const CYCLE_B = CYCLE_A;
      export function cycle(p: any) { requireRole(p, CYCLE_A); }
      let MUTABLE = ['app.admin']; export function mutable(p: any) { requireRole(p, MUTABLE); }
    `,
    'left.ts': `export const AMBIGUOUS = ['app.admin'] as const;`,
    'right.ts': `export const AMBIGUOUS = ['app.approver'] as const;`,
    'both.ts': `export * from './left'; export * from './right';`,
    'ambiguous.ts': `import { AMBIGUOUS } from './both'; import {requireRole} from './libs/auth';
      export function ambiguous(p: any) {requireRole(p, AMBIGUOUS);}`,
  });
  for (const name of ['namespace', 'objectAlias', 'local'])
    assert.equal(grants(r, name)[0]?.meta?.requires, 'app.approver', name);
  for (const name of ['bounded', 'shadow', 'cycle', 'mutable', 'ambiguous'])
    assert.equal(grants(r, name)[0]?.meta?.requires, '', name);
});

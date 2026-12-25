import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '../dist/index.js';
import { buildIndex, journey, journeyLifecycles, type GraphNode, type GraphEdge } from '@farsight/core';

let parsed: ReturnType<typeof ingestRepo> | undefined;
function fixture() {
  return (parsed ??= (async () => {
    const root = mkdtempSync(join(tmpdir(), 'nested-create-'));
    try {
      writeFileSync(
        join(root, 'schema.ts'),
        `export const migration=\`CREATE TABLE accounts (
 id text,
 status text CHECK (status IN ('PENDING','ACTIVE'))
); CREATE TABLE links (
 id text,
 status text CHECK (status IN ('ACTIVE','INACTIVE'))
); CREATE TABLE memberships (account_id text);\`;`,
      );
      writeFileSync(
        join(root, 'repository.ts'),
        `export class PgAccountRepository {
 async createForContact(input) {
  await this.lockContact(input.contactId);
  const account=await this.createAccount(input.account);
  await this.createMembership({...input.membership,accountId:account.id});
  await this.createLink({contactId:input.contactId,accountId:account.id,...input.link});
  return {outcome:'created',account};
 }
 async lockContact(id){return this.q.query('SELECT id FROM contacts WHERE id = $1',[id]);}
 async forwardName(name){await db.accounts.update({id:'account-1'},{name});return this.generatedAccount(name);}
 async generatedAccount(name){return this.createAccount({name,status:chooseInitialStatus()});}
 async createAlias(input){return this.createAccount(input.rowData);}
 async createDefault(input){return this.createAccountDefault(input.account);}
 async createAccountDefault(row){return this.q.query('INSERT INTO accounts (name,status) VALUES ($1,$2)',[row.name,row.status ?? 'PENDING']);}
 async createLinkOverridden(input){return this.createLink({...input.link,status:'INACTIVE'});}
 async createAccount(row){return this.q.query('INSERT INTO accounts (name,status) VALUES ($1,$2) RETURNING *',[row.name,row.status]);}
 async createLink(row){return this.q.query('INSERT INTO links (contact_id,account_id,status,linked_via) VALUES ($1,$2,$3,$4)',[row.contactId,row.accountId,row.status,row.linkedVia]);}
 async createMembership(row){return this.q.query('INSERT INTO memberships (account_id) VALUES ($1)',[row.accountId]);}
}`,
      );
      writeFileSync(
        join(root, 'service.ts'),
        `import {PgAccountRepository} from './repository';
const repo=new PgAccountRepository();
export async function registerContact(){return repo.createForContact({contactId:'contact-1',account:{name:'Invented',status:'PENDING'},membership:{},link:{status:'ACTIVE',linkedVia:'auto'}});}
export async function noStatus(){return repo.createForContact({contactId:'contact-2',account:{name:'Invented'},membership:{},link:{linkedVia:'auto'}});}
export async function unknownRecord(){return repo.createForContact({contactId:'contact-3',mystery:{status:'PENDING'},membership:{}});}
export async function directCreate(){return repo.createAccount({name:'Invented',status:'PENDING'});}
export async function nameOnlyForward(){return repo.forwardName('Invented');}
export async function aliasCreate(){return repo.createAlias({rowData:{name:'Invented',status:'PENDING'}});}
export async function defaultMissingRow(){return repo.createDefault({});}
export async function defaultEmptyRow(){return repo.createDefault({account:{name:'Invented'}});}
export async function overwritten(){return repo.createLinkOverridden({link:{status:'ACTIVE'}});}
export async function unreadStatus(next){return repo.createForContact({account:{status:next},link:{status:next}});}
`,
      );
      return await ingestRepo(root, {
        repoName: 'contacts',
        openapi: false,
        design: false,
        tests: false,
        stories: false,
        projects: false,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  })());
}

test('nested whole-row forwarding and an intra-class spread retain each SQL insert table', async () => {
  const g = await fixture();
  for (const [table, status] of [
    ['accounts', 'PENDING'],
    ['links', 'ACTIVE'],
  ]) {
    const n = g.nodes.find((n) => n.id === `contacts::table::${table}`)!;
    const rows = n.lifecycle!.transitions.filter((t) => t.by.endsWith('::registerContact'));
    assert.equal(rows.length, 1, table);
    assert.equal(rows[0]!.to, status);
    assert.equal(rows[0]!.operation, 'create');
  }
});
test('the followed SQL binding identifies the record even when the row property has no table name', async () => {
  const g = await fixture(),
    n = g.nodes.find((n) => n.id === 'contacts::table::accounts')!;
  assert.ok(
    n.lifecycle!.transitions.some(
      (t) => t.by.endsWith('::aliasCreate') && t.to === 'PENDING' && t.operation === 'create',
    ),
  );
});

test('nested objects without a status and unknown record properties mint no creation move', async () => {
  const g = await fixture();
  for (const n of g.nodes)
    for (const t of n.lifecycle?.transitions ?? []) assert.ok(!/::(noStatus|unknownRecord|unreadStatus)$/.test(t.by));
  assert.ok(!g.nodes.find((n) => n.name === 'unknownRecord')!.tags.includes('unresolved:status-write'));
  const links = g.nodes.find((n) => n.id === 'contacts::table::links')!;
  assert.ok(!links.lifecycle!.transitions.some((t) => t.by.endsWith('::overwritten')));
  assert.ok(
    links.lifecycle!.transitions.some(
      (t) => t.by.endsWith('::PgAccountRepository.createLinkOverridden') && t.to === 'INACTIVE',
    ),
  );
});
test('the existing top-level create call remains a creation move', async () => {
  const g = await fixture(),
    n = g.nodes.find((n) => n.id === 'contacts::table::accounts')!;
  assert.deepEqual(
    n
      .lifecycle!.transitions.filter((t) => t.by.endsWith('::directCreate'))
      .map((t) => ({ to: t.to, operation: t.operation })),
    [{ to: 'PENDING', operation: 'create' }],
  );
});
test('a declared registration journey owns the account created from its nested row literal', async () => {
  const g = await fixture(),
    handler = g.nodes.find((n) => n.name === 'registerContact')!;
  const flow: GraphNode = { id: 'contacts::flow::register', kind: 'flow', name: 'Register an account', tags: [] };
  const screen: GraphNode = {
    id: 'contacts::page::register',
    kind: 'page',
    name: 'Registration',
    tags: [],
    design: { id: 'register', status: 'both', operations: ['registerContact'] },
  };
  const route: GraphNode = {
    id: 'contacts::route::register',
    kind: 'route',
    name: 'POST /accounts',
    tags: [],
    contract: { status: 'both', spec: { path: 'accounts.yaml', operationId: 'registerContact' } },
  };
  const edges: GraphEdge[] = [
    { id: 'flow', kind: 'renders', from: flow.id, to: screen.id },
    { id: 'http', kind: 'http', from: screen.id, to: route.id },
    { id: 'handler', kind: 'calls', from: route.id, to: handler.id },
  ];
  const index = buildIndex([...g.nodes, flow, screen, route], [...g.edges, ...edges]);
  const records = journeyLifecycles(index, journey(index, flow.id));
  assert.ok(records.some((r) => r.nodeId === 'contacts::table::accounts' && r.journeyRecord?.own));
});

test('a default applies to a missing status field, never to a missing intermediate row', async () => {
  const g = await fixture(),
    table = g.nodes.find((n) => n.id === 'contacts::table::accounts')!;
  assert.ok(!table.lifecycle!.transitions.some((t) => t.by.endsWith('::defaultMissingRow')));
  assert.ok(
    table.lifecycle!.transitions.some(
      (t) => t.by.endsWith('::defaultEmptyRow') && t.to === 'PENDING' && t.operation === 'create',
    ),
  );
});

test('an unrelated forwarded name argument does not gain an unread-status audit note', async () => {
  const g = await fixture();
  assert.ok(!g.nodes.find((n) => n.name === 'nameOnlyForward')!.tags.includes('unresolved:status-write'));
});

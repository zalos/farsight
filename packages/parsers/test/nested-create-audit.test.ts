import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '../dist/index.js';

test('opaque creation forwarders gain no audit tag; a locally resolved partial creation gains exactly one', async () => {
  const root = mkdtempSync(join(tmpdir(), 'creation-audit-'));
  try {
    writeFileSync(
      join(root, 'schema.ts'),
      `export const migration=\`CREATE TABLE accounts(id text,status text CHECK(status IN ('PENDING','ACTIVE'))); CREATE TABLE links(id text,status text CHECK(status IN ('PENDING','ACTIVE'))); CREATE TABLE notifications(id text,status text CHECK(status IN ('PENDING','ACTIVE')));\`;`,
    );
    writeFileSync(
      join(root, 'repository.ts'),
      `export class Repository {
   async insertAccount(row){return db.query('INSERT INTO accounts(status) VALUES($1)',[row.status]);}
   async insertLink(row){return db.query('INSERT INTO links(status) VALUES($1)',[row.status]);}
   async insertNotification(row){return db.query('INSERT INTO notifications(status) VALUES($1)',[row.status]);}
   async createAccount(ctx,row){return this.insertAccount(row);}
   async createLink(row){return this.insertLink(row);}
   async send(message){return this.insertNotification(message);}
   async createInternal(input){await this.createAccount({},input.account);return this.createLink({status:computeStatus()});}
   async createWhole(input){await this.createAccount({},input.account);return this.createLink(input.link);}
  }`,
    );
    writeFileSync(
      join(root, 'service.ts'),
      `import {Repository} from './repository';const repo=new Repository();const notifier=new Repository();
   export async function createAccountHandler(req){const input=schema.parse(await req.json());return repo.createAccount({},input);}
   export async function linkAccount(c,input){return repo.createLink(input.link);}
   export async function sendAfterCommit(tx,message){return notifier.send(message);}
   export async function registerContact(ctx,input){return repo.createWhole({account:{status:'PENDING'},link:{status:'ACTIVE'}});}
   export async function registerHandler(req){return registerContact({},schema.parse(await req.json()));}
   export async function internalOnly(){return repo.createInternal({account:{status:'PENDING'}});}
   export async function partialCaller(){return repo.createWhole({account:{status:'PENDING'},link:{status:computeStatus()}});}
  `,
    );
    const g = await ingestRepo(root, {
      repoName: 'audit',
      openapi: false,
      design: false,
      tests: false,
      stories: false,
      projects: false,
    });
    const callers = g.nodes.filter((n) => n.loc?.path === 'service.ts' && n.kind === 'function');
    const tagged = callers
      .filter((n) => n.tags.includes('unresolved:status-write'))
      .map((n) => n.name)
      .sort();
    assert.deepEqual(tagged, ['partialCaller']);
    assert.equal(tagged.length, 1);
    const accounts = g.nodes.find((n) => n.id === 'audit::table::accounts')!;
    assert.equal(
      accounts.lifecycle!.transitions.filter(
        (t) => t.by.endsWith('::partialCaller') && t.to === 'PENDING' && t.operation === 'create',
      ).length,
      1,
    );
    const links = g.nodes.find((n) => n.id === 'audit::table::links')!;
    assert.ok(!links.lifecycle!.transitions.some((t) => t.by.endsWith('::partialCaller')));
    for (const [table, status] of [
      [accounts, 'PENDING'],
      [links, 'ACTIVE'],
    ] as const)
      assert.equal(
        table.lifecycle!.transitions.filter(
          (t) => t.by.endsWith('::registerContact') && t.to === status && t.operation === 'create',
        ).length,
        1,
      );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

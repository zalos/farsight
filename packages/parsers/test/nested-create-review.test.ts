import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '../dist/index.js';

async function read(repository: string, caller: string) {
  const root = mkdtempSync(join(tmpdir(), 'nested-create-review-'));
  try {
    writeFileSync(
      join(root, 'schema.ts'),
      `export const migration=\`CREATE TABLE accounts (id text,status text CHECK(status IN ('PENDING','ACTIVE'))); CREATE TABLE links (id text,status text CHECK(status IN ('ACTIVE','INACTIVE')));\`;`,
    );
    writeFileSync(join(root, 'repository.ts'), `export class Repository { ${repository} }`);
    writeFileSync(
      join(root, 'service.ts'),
      `import {Repository} from './repository'; const repo=new Repository(); ${caller}`,
    );
    const g = await ingestRepo(root, {
      repoName: 'review',
      openapi: false,
      design: false,
      tests: false,
      stories: false,
      projects: false,
    });
    const moves = (writer: string, table = 'accounts') =>
      g.nodes
        .find((n) => n.id === `review::table::${table}`)!
        .lifecycle?.transitions.filter((t) => t.by.endsWith('::' + writer)) ?? [];
    const unread = (writer: string) => g.nodes.find((n) => n.name === writer)!.tags.includes('unresolved:status-write');
    return { g, moves, unread };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const insert = `async insert(row){ return db.query('INSERT INTO accounts (status) VALUES ($1)',[row.status ?? 'PENDING']); }`;

test('a child default cannot override a property preceding a forwarded spread', async () => {
  const f = await read(
    `${insert} async create(input){return this.insert({status:'ACTIVE',...input.account});}`,
    `export function omitted(){return repo.create({account:{name:'Invented'}})} export function explicit(){return repo.create({account:{status:'ACTIVE'}})}`,
  );
  assert.deepEqual(f.moves('omitted'), []);
  assert.ok(f.unread('omitted'));
  assert.deepEqual(
    f.moves('explicit').map((t) => t.to),
    ['ACTIVE'],
  );
});
test('two spreads and a destructured parameter default never invent the child default', async () => {
  const f = await read(
    `${insert} async spreads(input){return this.insert({...input.base,...input.account});} async defaults({status='ACTIVE'}){return this.insert({status});} async directDefault({status='ACTIVE'}){return db.query('INSERT INTO accounts (status) VALUES ($1)',[status ?? 'PENDING']);}`,
    `export function spreadCall(){return repo.spreads({base:{status:'ACTIVE'},account:{}})} export function defaultCall(){return repo.defaults({})} export function explicit(){return repo.defaults({status:'ACTIVE'})} export function directDefault(){return repo.directDefault({})}`,
  );
  assert.deepEqual(f.moves('spreadCall'), []);
  assert.ok(f.unread('spreadCall'));
  assert.deepEqual(f.moves('defaultCall'), []);
  assert.ok(f.unread('defaultCall'));
  assert.deepEqual(f.moves('directDefault'), []);
  assert.ok(f.unread('directDefault'));
  assert.deepEqual(
    f.moves('explicit').map((t) => t.to),
    ['ACTIVE'],
  );
});
test('an absent optional forwarded row does not veto a direct or nested resolved insert', async () => {
  const f = await read(
    `async direct(input){await db.query('INSERT INTO accounts (status) VALUES ($1)',[input.status]);if(input.link) await this.link(input.link);} async nested(input){await this.account(input.account);if(input.link) await this.link(input.link);} async account(row){return db.query('INSERT INTO accounts (status) VALUES ($1)',[row.status]);} async link(row){return db.query('INSERT INTO links (status) VALUES ($1)',[row.status]);}`,
    `export function direct(){return repo.direct({status:'PENDING'})} export function nested(){return repo.nested({account:{status:'PENDING'}})} export function both(){return repo.nested({account:{status:'PENDING'},link:{status:'ACTIVE'}})}`,
  );
  for (const writer of ['direct', 'nested', 'both'])
    assert.deepEqual(
      f.moves(writer).map((t) => t.to),
      ['PENDING'],
      writer,
    );
  assert.deepEqual(
    f.moves('both', 'links').map((t) => t.to),
    ['ACTIVE'],
  );
  assert.deepEqual(f.moves('direct', 'links'), []);
  assert.deepEqual(f.moves('nested', 'links'), []);
});
test('an omitted top-level defaulted row keeps the existing default move', async () => {
  const f = await read(
    `async create(row={}){return db.query('INSERT INTO accounts (status) VALUES ($1)',[row.status ?? 'PENDING']);} async nested(input){return this.create(input.account);}`,
    `export function omitted(){return repo.create()} export function empty(){return repo.create({})} export function missingNested(){return repo.nested({})}`,
  );
  assert.deepEqual(
    f.moves('omitted').map((t) => t.to),
    ['PENDING'],
  );
  assert.deepEqual(
    f.moves('empty').map((t) => t.to),
    ['PENDING'],
  );
  assert.deepEqual(f.moves('missingNested'), []);
});

test('bounded summaries are independent of declaration order and retain separate caller literals', async () => {
  const methods = [
    insert,
    `async deepest(row){return this.insert(row);}`,
    `async middle(row){return this.deepest(row);}`,
    `async outer(row){return this.middle(row);}`,
  ];
  for (const repository of [methods.join('\n'), methods.reverse().join('\n')]) {
    const f = await read(
      repository,
      `export function tooDeep(){return repo.outer({status:'PENDING'})} export function shorter(){return repo.middle({status:'PENDING'})} export function other(){return repo.middle({status:'ACTIVE'})}`,
    );
    assert.deepEqual(f.moves('tooDeep'), []);
    assert.ok(f.unread('tooDeep'));
    assert.deepEqual(
      f.moves('shorter').map((t) => t.to),
      ['PENDING'],
    );
    assert.deepEqual(
      f.moves('other').map((t) => t.to),
      ['ACTIVE'],
    );
  }
});
test('partial bounded and upsert children report unread work without hiding a proven creation', async () => {
  const f = await read(
    `${insert} async create(input){await this.insert(input.account);await this.upsert(input.link);} async upsert(row){return db.query('INSERT INTO links (status) VALUES ($1) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status',[row.status]);}`,
    `export function partial(){return repo.create({account:{status:'PENDING'},link:{status:'ACTIVE'}})}`,
  );
  assert.deepEqual(
    f.moves('partial').map((t) => t.to),
    ['PENDING'],
  );
  assert.ok(f.unread('partial'));
  assert.deepEqual(f.moves('partial', 'links'), []);
});
test('a recursive creation forward terminates and keeps its independent proven sink', async () => {
  const f = await read(
    `${insert} async loop(input){if(again())await this.loop(input);return this.insert(input.account);}`,
    `export function recursive(){return repo.loop({account:{status:'PENDING'}})}`,
  );
  assert.deepEqual(
    f.moves('recursive').map((t) => t.to),
    ['PENDING'],
  );
  assert.ok(f.unread('recursive'));
});

test('implementations with different child defaults never agree on an invented status', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nested-create-defaults-'));
  try {
    writeFileSync(
      join(root, 'schema.ts'),
      `export const migration=\`CREATE TABLE accounts(id text,status text CHECK(status IN ('PENDING','ACTIVE')));\`;`,
    );
    writeFileSync(
      join(root, 'repository.ts'),
      `interface Store {insert(row):Promise<unknown>} class PendingStore implements Store {async insert(row){return db.query('INSERT INTO accounts(status) VALUES($1)',[row.status ?? 'PENDING']);}} class ActiveStore implements Store {async insert(row){return db.query('INSERT INTO accounts(status) VALUES($1)',[row.status ?? 'ACTIVE']);}} export class Repository {constructor(private store:Store){} async create(input){return this.store.insert(input.account);}}`,
    );
    writeFileSync(
      join(root, 'service.ts'),
      `import {Repository} from './repository'; const repo=new Repository(); export function omitted(){return repo.create({account:{}})} export function explicit(){return repo.create({account:{status:'ACTIVE'}})}`,
    );
    const g = await ingestRepo(root, {
      repoName: 'review',
      openapi: false,
      design: false,
      tests: false,
      stories: false,
      projects: false,
    });
    const moves = g.nodes.find((n) => n.id === 'review::table::accounts')!.lifecycle!.transitions;
    assert.ok(!moves.some((t) => t.by.endsWith('::omitted')));
    assert.ok(g.nodes.find((n) => n.name === 'omitted')!.tags.includes('unresolved:status-write'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

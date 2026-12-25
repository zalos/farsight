import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '../dist/index.js';
import { buildIndex, journey, journeyLifecycles, type GraphNode, type GraphEdge } from '@farsight/core';

test('a declared insert enters the record lifecycle even beside another status-bearing write', async () => {
  const root = mkdtempSync(join(tmpdir(), 'journey-create-'));
  try {
    writeFileSync(
      join(root, 'schema.ts'),
      `
export const migration=\`CREATE TABLE accounts (
 id text,
 status text CHECK (status IN ('PENDING','ACTIVE'))
);
CREATE TABLE messages (
 id text,
 status text CHECK (status IN ('PENDING','SENT'))
);\`;
export const accounts='accounts';
export const messages='messages';`,
    );
    writeFileSync(
      join(root, 'handler.ts'),
      `import {accounts,messages} from './schema';
export async function register(){
 await db.insert(accounts).values({status:'PENDING'});
 await db.insert(messages).values({status:'PENDING'});
}
export async function nameOnly(){
 await db.insert(accounts).values({name:'New account'});
 await db.insert(messages).values({status:'PENDING'});
}
export async function upsert(){
 await db.insert(accounts).values({status:'PENDING'}).onConflictDoUpdate({target:accounts.id,set:{name:'Existing'}});
}`,
    );
    const g = await ingestRepo(root, {
      repoName: 'registration',
      openapi: false,
      design: false,
      tests: false,
      stories: false,
      projects: false,
    });
    const account = g.nodes.find((n) => n.kind === 'table' && n.name === 'accounts')!;
    assert.ok(
      account.lifecycle?.transitions.some((t) => t.to === 'PENDING' && t.operation === 'create'),
      JSON.stringify(g.nodes.filter((n) => n.kind === 'table').map((n) => ({ id: n.id, life: n.lifecycle }))),
    );
    assert.ok(!account.lifecycle!.transitions.some((t) => t.by.endsWith('::nameOnly')));
    assert.ok(
      account.lifecycle!.transitions.filter((t) => t.by.endsWith('::upsert')).every((t) => t.operation === undefined),
    );
    const handler = g.nodes.find((n) => n.name === 'register')!;
    const flow: GraphNode = { id: 'registration::flow::register', kind: 'flow', name: 'Register an account', tags: [] };
    const screen: GraphNode = {
      id: 'registration::page::register',
      kind: 'page',
      name: 'Registration',
      tags: [],
      design: { id: 'register', status: 'both', operations: ['register'] },
    };
    const route: GraphNode = {
      id: 'registration::route::register',
      kind: 'route',
      name: 'POST /accounts',
      tags: [],
      contract: { status: 'both', spec: { path: 'accounts.yaml', operationId: 'register' } },
    };
    const edges: GraphEdge[] = [
      { id: 'flow', kind: 'renders', from: flow.id, to: screen.id },
      { id: 'http', kind: 'http', from: screen.id, to: route.id },
      { id: 'handler', kind: 'calls', from: route.id, to: handler.id },
    ];
    const index = buildIndex([...g.nodes, flow, screen, route], [...g.edges, ...edges]);
    assert.deepEqual(
      journeyLifecycles(index, journey(index, flow.id))
        .filter((r) => r.journeyRecord.own)
        .map((r) => r.nodeId),
      [account.id],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

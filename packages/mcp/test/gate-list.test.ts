import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { gateListFixture } from '../../core/test/fixtures/gate-list.ts';

for (const view of ['timeline', 'business'])
  test(`MCP journey ${view} prints one requirement and its six places on the action`, async () => {
    const f = gateListFixture();
    const dir = mkdtempSync(join(tmpdir(), 'farsight-gate-list-'));
    const graph = join(dir, 'graph.json');
    writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
    const { server } = createMcpServer(graph, { tools: 'all' });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'gate-list-test', version: '0' });
    try {
      await server.connect(serverSide);
      await client.connect(clientSide);
      const result = await client.callTool({ name: 'journey', arguments: { entry: f.flow, view, budget: 100_000 } });
      assert.ok(!result.isError);
      const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
      const needs = text
        .split('\n')
        .filter((line) => (view === 'business' ? line.trim().startsWith('needs:') : line.startsWith('  business ·')));
      assert.equal(needs.length, 1);
      assert.match(needs[0]!, /6 places/);
      assert.match(needs[0]!, /no test is known to reach it/);
      assert.doesNotMatch(needs[0]!, /Account is active/);
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

test('MCP action preconditions cite every folded place with its id and location and retain the group verdict', async () => {
  const f = gateListFixture();
  const dir = mkdtempSync(join(tmpdir(), 'farsight-gate-places-'));
  const graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'places', version: '0' });
  try {
    await server.connect(s);
    await client.connect(c);
    const result = await client.callTool({
      name: 'journey',
      arguments: { entry: f.flow, view: 'timeline', budget: 100_000 },
    });
    const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
    for (const id of f.guards) {
      assert.ok(text.includes(id), id);
      assert.ok(text.includes(f.nodes.find((n) => n.id === id)!.loc!.path + ':1'));
    }
    assert.match(text, /0 of 6 places reached/);
    assert.match(text, /no test is known to reach it/);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP business keeps authored role words and visibly distinguishes the accepted lists', async () => {
  const f = gateListFixture(2, false);
  for (const [i, id] of f.guards.entries()) {
    const guard = f.nodes.find((n) => n.id === id)!;
    delete guard.precondition;
    guard.kind = 'guard';
    guard.name = 'requireRole: Operators may proceed';
    const edge = f.edges.find((e) => e.from === id)!;
    edge.kind = 'guards';
    edge.meta = { requires: i ? 'b' : 'a' };
  }
  const dir = mkdtempSync(join(tmpdir(), 'farsight-role-words-'));
  const graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'role-words', version: '0' });
  try {
    await server.connect(s);
    await client.connect(c);
    const result = await client.callTool({
      name: 'journey',
      arguments: { entry: f.flow, view: 'business', budget: 100_000 },
    });
    const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
    const needs = text.split('\n').find((s) => s.trim().startsWith('needs:'))!;
    assert.match(needs, /Operators may proceed \(a\)/);
    assert.match(needs, /Operators may proceed \(b\)/);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { gateListFixture } from '../../core/test/fixtures/gate-list.ts';

async function withRefusal(
  fn: (
    text: (name: string, args: Record<string, unknown>) => Promise<string>,
    flow: string,
    gate: string,
  ) => Promise<void>,
) {
  const f = gateListFixture(1, false),
    node = f.nodes.find((n) => n.id === f.guards[0])!;
  node.name = 'sendOrder: orders.status must be approved';
  Object.assign(node.precondition!, {
    requires: ['approved'],
    words: 'Only approved orders can be sent',
    wordsFrom: 'message',
  });
  const dir = mkdtempSync(join(tmpdir(), 'farsight-refusal-')),
    graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' }),
    [c, s] = InMemoryTransport.createLinkedPair(),
    client = new Client({ name: 'refusal', version: '0' });
  try {
    await server.connect(s);
    await client.connect(c);
    const text = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      assert.ok(!r.isError, JSON.stringify(r.content));
      return (r.content as { text: string }[]).map((c) => c.text).join('\n');
    };
    await fn(text, f.flow, node.id);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('MCP prints the code requirement separately from the refusal', async () => {
  await withRefusal(async (text, flow) => {
    const walk = await text('journey', { entry: flow, view: 'timeline', budget: 100000 });
    assert.match(walk, /orders.status ∈ \{approved\} — Refused with: "Only approved orders can be sent"/);
    assert.doesNotMatch(walk, /Refused (?:when|with): ["“]?orders.status/);
  });
});

test('MCP never labels refusal-derived words as an authored guard annotation', async () => {
  await withRefusal(async (text, _flow, gateId) => {
    const gate = await text('gate', { node_id: gateId, budget: 100000 });
    assert.doesNotMatch(gate, /what it requires \(the @guard words\)/);
    assert.match(gate, /Refused with: "Only approved orders can be sent"/);
  });
});

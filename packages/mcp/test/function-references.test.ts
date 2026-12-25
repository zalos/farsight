import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';

test('MCP describe and impact keep reference-only use apart from callers and execution hops', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-function-references-'));
  const graph = join(dir, 'graph.json');
  const nodes = ['save', 'registry', 'caller', 'wrapper', 'unused'].map((name) => ({
    id: `orders::${name}`,
    name,
    kind: 'function',
    tags: [],
  }));
  const edges = [
    { id: 'ref', kind: 'references', from: 'orders::registry', to: 'orders::save' },
    { id: 'wrap', kind: 'calls', from: 'orders::wrapper', to: 'orders::registry' },
  ];
  writeFileSync(graph, JSON.stringify({ nodes, edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'references-test', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: { ...args, budget: 100000 } });
      assert.ok(!result.isError);
      return (result.content as { text: string }[]).map((c) => c.text).join('\n');
    };
    for (const args of [{ context: false }, {}]) {
      const description = await call('describe_node', { node_id: 'orders::save', ...args });
      assert.match(description, /referenced, no direct caller/);
      assert.doesNotMatch(description, /nothing in this graph uses it/);
    }
    const impact = await call('impact_of', { node_id: 'orders::save' });
    assert.match(impact, /referenced, no direct caller/);
    assert.match(impact, /referenced by\n.*registry/);
    assert.doesNotMatch(impact, /## hop|nothing in this graph uses it|wrapper/);
    const downstream = await call('impact_of', { node_id: 'orders::registry', direction: 'downstream' });
    assert.match(downstream, /references, no direct calls/);
    assert.doesNotMatch(downstream, /has a direct caller|## hop/);
    const none = await call('describe_node', { node_id: 'orders::unused', context: false });
    assert.match(none, /no caller/);
    assert.doesNotMatch(none, /referenced, no direct caller/);
    const called = await call('describe_node', { node_id: 'orders::registry', context: false });
    assert.match(called, /has a direct caller/);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

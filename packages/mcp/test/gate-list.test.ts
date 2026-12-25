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
      assert.doesNotMatch(needs[0]!, /Account is active/);
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

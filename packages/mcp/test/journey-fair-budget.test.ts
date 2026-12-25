import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { asymmetricFixture } from '../../core/test/fixtures/fair-walk.ts';

test('the default MCP printer keeps descendants first available under a later action', async () => {
  const f = asymmetricFixture();
  const dir = mkdtempSync(join(tmpdir(), 'fair-walk-'));
  const file = join(dir, 'graph.json');
  writeFileSync(file, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(file, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fair-walk', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const result = await client.callTool({ name: 'journey', arguments: { entry: f.flow, depth: 6, budget: 100000 } });
    const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
    assert.match(text, /\[function\] newWork/);
    assert.doesNotMatch(text, /Other.*declared actions not reached/);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

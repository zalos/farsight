import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { supportingWritesFixture } from '../../core/test/fixtures/supporting-writes.ts';
for (const kind of ['gate', 'action'] as const)
  test(`MCP business journey retains ${kind === 'action' ? 'the direct action record' : 'only the supporting write count'}`, async () => {
    const f = supportingWritesFixture(kind),
      dir = mkdtempSync(join(tmpdir(), 'supporting-journey-')),
      file = join(dir, 'graph.json');
    writeFileSync(file, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
    const { server } = createMcpServer(file, { tools: 'all' });
    const [a, b] = InMemoryTransport.createLinkedPair(),
      client = new Client({ name: 'supporting-journey', version: '0' });
    try {
      await server.connect(b);
      await client.connect(a);
      const r = await client.callTool({
        name: 'journey',
        arguments: { entry: f.flow, view: 'business', budget: 100000 },
      });
      assert.ok(!r.isError);
      const text = (r.content as { text: string }[]).map((c) => c.text).join('\n');
      if (kind === 'gate') {
        assert.doesNotMatch(text, /records: writes sessions/);
        assert.match(text, /1 supporting record write/);
      } else {
        assert.match(text, /records: writes sessions/);
        assert.doesNotMatch(text, /supporting record write/);
      }
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

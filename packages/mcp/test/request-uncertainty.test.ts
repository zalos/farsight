import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { requestFixture } from '../../core/test/fixtures/unmatched-request.ts';

for (const host of [false, true])
  test(`MCP business distinguishes an unmatched ${host ? 'host' : 'literal path'} from a third party`, async () => {
    const f = requestFixture({ host, server: true });
    const dir = mkdtempSync(join(tmpdir(), 'farsight-request-'));
    writeFileSync(join(dir, 'graph.json'), JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
    const { server } = createMcpServer(join(dir, 'graph.json'), { tools: 'all' });
    const [c, s] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'request-test', version: '0' });
    try {
      await server.connect(s);
      await client.connect(c);
      const result = await client.callTool({
        name: 'journey',
        arguments: { entry: f.flow, view: 'business', budget: 100_000 },
      });
      const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
      assert.ok(!result.isError, text);
      assert.doesNotMatch(text, /:param|api\/items|reaches:/);
      if (host) assert.match(text, /destination host was not read/);
      else assert.doesNotMatch(text, /destination host was not read/);
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

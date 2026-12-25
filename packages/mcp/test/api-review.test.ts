import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { apiReviewFixture } from '../../core/test/fixtures/api-review.ts';

test('MCP proposed API drift reads the same guard tiers and unmatched declarations as the CLI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-api-config-'));
  const f = apiReviewFixture();
  delete f.nodes[2]!.gateTier;
  f.nodes[2]!.name = 'requireApprover';
  const graph = join(dir, 'graph.json');
  const spec = join(dir, 'api.json');
  writeFileSync(graph, JSON.stringify({ version: 1, roots: { app: dir }, nodes: f.nodes, edges: f.edges, meta: {} }));
  writeFileSync(spec, JSON.stringify(f.doc));
  writeFileSync(
    join(dir, 'farsight.config.json'),
    JSON.stringify({ gateTiers: { requireApprover: 'technical', unknownCheck: 'policy' } }),
  );
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'api-config-review', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const result = await client.callTool({ name: 'api_drift', arguments: { spec, repo: 'app', budget: 100_000 } });
    assert.ok(!result.isError);
    const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
    assert.match(text, /unknownCheck.*none indexed/);
    assert.match(text, /requireApprover: on 1 operation/);
    assert.doesNotMatch(text, /security-missing-in-spec/);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { evidenceFixture, HEAD } from '../../core/test/fixtures/evidence-freshness.ts';

test('MCP test_coverage prints the whole historical word and core freshness sentence, with an unchanged control', async () => {
  for (const freshness of ['changed', 'unchanged'] as const) {
    const { index, page } = evidenceFixture(freshness);
    const dir = mkdtempSync(join(tmpdir(), 'farsight-evidence-label-'));
    const path = join(dir, 'graph.json');
    writeFileSync(
      path,
      JSON.stringify({
        nodes: [...index.byId.values()],
        edges: [...index.out.values()].flat(),
        meta: { commit: HEAD, sync: 3, repos: { shop: { files: 1 } } },
      }),
    );
    const { server } = createMcpServer(path, { tools: 'all' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'freshness-test', version: '0' });
    try {
      await server.connect(b);
      await client.connect(a);
      const result = await client.callTool({ name: 'test_coverage', arguments: { node: page, budget: 100000 } });
      const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
      assert.equal(result.isError, undefined);
      if (freshness === 'changed')
        assert.match(
          text,
          /seen by a coverage run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/,
        );
      else assert.doesNotMatch(text, /stale —|⚠ the code changed/);
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

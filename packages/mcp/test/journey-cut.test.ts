import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { cutFixture } from '../../core/test/fixtures/journey-cut.ts';

for (const kind of ['cap', 'render', 'uncut', 'repeat'] as const) {
  const negative = kind === 'uncut' || kind === 'repeat';
  test(`MCP journey, tour and the CLI ${negative ? `print no cut line for a ${kind} walk` : `name the ${kind} cut and the declared actions not reached`}`, async () => {
    const f = cutFixture(kind);
    const dir = mkdtempSync(join(tmpdir(), 'farsight-cut-'));
    const graph = join(dir, 'graph.json');
    writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
    const { server } = createMcpServer(graph, { tools: 'all' });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'journey-cut-test', version: '0' });
    try {
      await server.connect(serverSide);
      await client.connect(clientSide);
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await client.callTool({ name, arguments: { ...args, budget: 100_000 } });
        assert.ok(!r.isError);
        return (r.content as { text: string }[]).map((c) => c.text).join('\n');
      };
      const outputs = [
        await call('journey', { entry: f.flow }),
        await call('journey', { entry: f.flow, view: 'business' }),
        await call('tour', { target: f.flow }),
        await call('tour', { target: f.flow, business: true }),
        execFileSync(
          process.execPath,
          [fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url)), 'tour', f.flow, '--graph', graph],
          { encoding: 'utf8' },
        ),
      ];
      for (const out of outputs) {
        if (negative) assert.doesNotMatch(out, /walk.*(?:was cut|stopped)|declared actions not reached/i);
        else {
          assert.match(out, /walk.*(?:was cut|stopped).*limit.*declared actions not reached:.*publish draft/i);
          assert.match(out, kind === 'cap' ? /work1197|work1198/ : /PublishPanel|publish panel/);
        }
      }
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

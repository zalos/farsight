import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';

for (const check of ['component', 'function-entry', 'rules'])
  test(`review ${check === 'rules' ? 5 : 2}: MCP ${check} keeps references separate from execution`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'farsight-ref-review-')),
      graph = join(dir, 'graph.json');
    const nodes = ['save', 'registry', 'entered'].map((name) => ({
      id: `orders::${name}`,
      name,
      kind: 'function',
      tags: [],
    }));
    nodes.push(
      { id: 'orders::screen', name: 'Screen', kind: 'component', tags: [] },
      { id: 'orders::component', name: 'Component', kind: 'component', tags: [] },
      { id: 'orders::guard', name: 'Hidden review', kind: 'guard', tags: [] },
    );
    const edges = [
      { id: 'ref', kind: 'references', from: 'orders::registry', to: 'orders::save' },
      { id: 'guard', kind: 'guards', from: 'orders::guard', to: 'orders::registry' },
      { id: 'render', kind: 'renders', from: 'orders::screen', to: 'orders::component' },
      { id: 'entry', kind: 'renders', from: 'orders::screen', to: 'orders::entered' },
    ];
    writeFileSync(graph, JSON.stringify({ nodes, edges, meta: {} }));
    const { server } = createMcpServer(graph, { tools: 'all' });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'reference-review-test', version: '0' });
    try {
      await server.connect(serverSide);
      await client.connect(clientSide);
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await client.callTool({ name, arguments: args });
        assert.ok(!r.isError);
        return (r.content as { text: string }[]).map((c) => c.text).join('\n');
      };
      if (check === 'rules') {
        assert.doesNotMatch(await call('list_rules', { query: 'orders::save' }), /Hidden review/);
        assert.match(await call('list_rules', { query: 'orders::registry' }), /Hidden review/);
      } else {
        assert.doesNotMatch(
          await call('describe_node', {
            node_id: `orders::${check === 'component' ? 'component' : 'entered'}`,
            context: false,
          }),
          /no (direct )?caller/,
        );
      }
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

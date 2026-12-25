import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { cutFixture } from '../../core/test/fixtures/journey-cut.ts';

test('MCP describes an image declaration without claiming bytes are on file', async () => {
  const f = cutFixture('uncut');
  const design = 'app::design::screens.json';
  const screen = f.nodes.find((n) => n.id === f.screen)!;
  screen.design = {
    ...screen.design!,
    image: { kind: 'file', path: 'missing.png' },
    url: 'https://example.com/design',
  };
  f.nodes.push({
    id: design,
    kind: 'design',
    name: 'Example screens',
    tags: [],
    loc: { repo: 'app', path: 'screens.json', line: 1 },
  });
  f.edges.push({ id: 'design-screen', kind: 'contains', from: design, to: screen.id });
  const dir = mkdtempSync(join(tmpdir(), 'farsight-image-declaration-'));
  const graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'image-declaration', version: '0' });
  try {
    await server.connect(s);
    await client.connect(c);
    for (const [name, args] of [
      ['journey', { entry: f.flow, view: 'timeline' }],
      ['design_surface', { design }],
    ] as const) {
      const result = await client.callTool({ name, arguments: { ...args, budget: 100000 } });
      assert.ok(!result.isError, JSON.stringify(result.content));
      const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
      assert.match(text, /image declared/);
      assert.doesNotMatch(text, /image on file/);
    }
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

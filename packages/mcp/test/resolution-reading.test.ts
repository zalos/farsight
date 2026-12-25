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
import { askResolutionFixture } from '../../core/test/fixtures/ask-resolution.ts';

test('review 11: MCP ask explains its repo, business, json and citation options', async () => {
  const f = askResolutionFixture();
  const dir = mkdtempSync(join(tmpdir(), 'farsight-ask-description-'));
  const graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'ask-description-test', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const description = (await client.listTools()).tools.find((t) => t.name === 'ask')!.description!;
    for (const word of ['repo', 'business', 'json', 'cites']) assert.ok(description.includes(word), word);
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const tool of ['impact_of', 'journey', 'test_coverage']) {
  for (const input of ['duplicate name', 'fuzzy name', 'route path', 'exact id']) {
    test(`MCP ${tool} ${input === 'exact id' ? 'prints no reading for an exact id' : `names the node read from a ${input}`}`, async () => {
      const f = askResolutionFixture();
      f.nodes.push({ ...f.nodes.find((n) => n.id === f.back)!, id: 'other::route::POST /orders/:id/send-back' });
      const query =
        input === 'exact id'
          ? f.back
          : input === 'duplicate name'
            ? 'POST /orders/:id/send-back'
            : input === 'fuzzy name'
              ? 'send-back'
              : '/orders/:id/send-back';
      const dir = mkdtempSync(join(tmpdir(), 'farsight-reading-'));
      const graph = join(dir, 'graph.json');
      writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
      const { server } = createMcpServer(graph, { tools: 'all' });
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: 'resolution-reading-test', version: '0' });
      try {
        await server.connect(serverSide);
        await client.connect(clientSide);
        const key = tool === 'impact_of' ? 'node_id' : tool === 'journey' ? 'entry' : 'node';
        const result = await client.callTool({ name: tool, arguments: { [key]: query, budget: 100_000 } });
        assert.ok(!result.isError);
        const text = (result.content as { text: string }[]).map((c) => c.text).join('\n');
        const readings = text.split('\n').filter((s) => s.startsWith('read as:'));
        assert.equal(readings.length, input === 'exact id' ? 0 : 1);
        if (input !== 'exact id') {
          assert.match(readings[0]!, /POST \/orders\/:id\/send-back/);
          assert.ok(readings[0]!.includes(f.back));
        }
      } finally {
        await client.close();
        await server.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
}

test('indexed MCP coverage names the resolved node and flow while raw documents and exact ids stay unchanged', async () => {
  const f = askResolutionFixture();
  f.nodes.find((n) => n.id === f.flow)!.design = { origin: 'manifest', status: 'both', id: 'orders' };
  const caseId = 'app::test::send back';
  f.nodes.push({
    id: caseId,
    kind: 'test',
    name: 'send back',
    tags: [],
    test: { level: 'unit', runner: 'node:test', suite: [], file: 'test/orders.test.ts' },
  });
  f.edges.push({ id: 'covers-back', kind: 'covers', from: caseId, to: f.back, meta: { evidence: 'declared' } });
  const dir = mkdtempSync(join(tmpdir(), 'farsight-indexed-reading-'));
  const graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'indexed-reading-test', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: { ...args, budget: 100_000 } });
      assert.ok(!r.isError);
      return (r.content as { text: string }[]).map((c) => c.text).join('\n');
    };
    for (const args of [{ node: 'send-back' }, { flow: 'Manage' }]) {
      const text = await call('test_coverage', args);
      assert.equal(text.split('\n').filter((s) => s.startsWith('read as:')).length, 1);
    }
    assert.doesNotMatch(await call('test_coverage', { flow: f.flow }), /read as:/);
    assert.equal(JSON.parse(await call('test_coverage', { node: 'send-back', raw: true })).node, f.back);
    assert.ok(JSON.parse(await call('impact_of', { node_id: 'send-back', format: 'json' })));
    for (const business of [false, true]) {
      const question = 'Who may send back?';
      const out = await call('ask', { question, business });
      assert.match(out, /read as:/);
      assert.match(out, /reviewer/);
      const cli = execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url)),
          'ask',
          question,
          '--graph',
          graph,
          ...(business ? ['--business'] : []),
        ],
        { encoding: 'utf8' },
      );
      assert.match(cli, /read as:/);
      assert.match(cli, /reviewer/);
    }
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

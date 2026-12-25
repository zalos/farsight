import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { GraphFile } from '../dist/graph-file.js';

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-mcp-reload-'));
  const path = join(dir, 'graph.json');
  const write = (sync: number, name = 'Original action') => {
    writeFileSync(
      path,
      JSON.stringify({
        nodes: [{ id: 'app::action', name, kind: 'function', tags: [] }],
        edges: [],
        meta: { sync, generatedAt: `2026-01-0${sync}T00:00:00Z` },
      }),
    );
  };
  write(1);
  const { server } = createMcpServer(path, { tools: 'all' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'graph-file-test', version: '0' });
  await server.connect(b);
  await client.connect(a);
  return {
    path,
    write,
    call: async (name: string, args = {}) => {
      const result = await client.callTool({ name, arguments: { ...args, budget: 100_000 } });
      assert.ok(!result.isError);
      return { result, text: (result.content as { text: string }[]).map((c) => c.text).join('\n') };
    },
    close: async () => {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('MCP reloads changed graph facts before answering once, while unchanged calls print nothing new', async () => {
  const f = await fixture();
  try {
    assert.doesNotMatch((await f.call('search_graph', { query: 'Original' })).text, /reloaded|stale/);
    f.write(2, 'Replacement action with new words');
    const next = await f.call('search_graph', { query: 'Replacement' });
    assert.match(next.text, /Replacement action with new words/);
    assert.match(next.text, /reloaded.*sync:1.*sync:2/);
    assert.equal((next.result._meta as any).graphCurrency.state, 'reloaded');
    assert.doesNotMatch((await f.call('search_graph', { query: 'Replacement' })).text, /reloaded|stale/);
    assert.match((await f.call('search_graph', { query: 'Original' })).text, /no matches/);
    assert.match((await f.call('graph_overview')).text, /loaded graph: sync:2.*build/);
  } finally {
    await f.close();
  }
});

test('an incomplete graph write keeps the old graph with a stale warning, then recovers automatically', async () => {
  const f = await fixture();
  try {
    writeFileSync(f.path, '{');
    const old = await f.call('search_graph', { query: 'Original' });
    assert.match(old.text, /Original action/);
    assert.match(old.text, /stale.*sync:1.*disk.*newer/);
    assert.equal((old.result._meta as any).graphCurrency.state, 'stale');
    const overview = (await f.call('graph_overview')).text;
    assert.doesNotMatch(overview, /keeping current — up to date/);
    assert.match(overview, /stale/);
    f.write(3, 'Recovered action');
    assert.match((await f.call('search_graph', { query: 'Recovered' })).text, /reloaded.*sync:1.*sync:3/);
  } finally {
    await f.close();
  }
});

test('reload notices travel in protocol metadata without changing JSON document text', async () => {
  const f = await fixture();
  try {
    const before = await f.call('decisions', { json: true });
    f.write(2, 'Replacement action');
    const after = await f.call('decisions', { json: true });
    assert.deepEqual(JSON.parse(after.text), JSON.parse(before.text));
    assert.equal((after.result._meta as any).graphCurrency.state, 'reloaded');
    writeFileSync(f.path, '{');
    const stale = await f.call('decisions', { json: true });
    assert.deepEqual(JSON.parse(stale.text), JSON.parse(before.text));
    assert.equal((stale.result._meta as any).graphCurrency.state, 'stale');
  } finally {
    await f.close();
  }
});

test('refresh_graph can reload a graph with no source roots without re-ingesting it', async () => {
  const f = await fixture();
  try {
    const out = await f.call('refresh_graph', { reload: true });
    assert.doesNotMatch(out.text, /no source roots/);
    assert.match(out.text, /loaded graph: sync:1/);
    assert.match((await f.call('search_graph', { query: 'Original' })).text, /Original action/);
  } finally {
    await f.close();
  }
});

test('unchanged calls stat once and never read the graph, while failed reads retry', () => {
  let reads = 0;
  let stats = 0;
  let identity = 'first';
  let broken = false;
  const file = new GraphFile(
    'unused',
    () => {
      reads++;
      if (broken) throw new Error('interrupted write');
      return identity;
    },
    () => {
      stats++;
      return identity;
    },
  );
  assert.equal(reads, 1);
  const before = stats;
  for (let n = 0; n < 100; n++) assert.equal(file.check(), undefined);
  assert.equal(stats - before, 100);
  assert.equal(reads, 1);
  identity = 'second';
  broken = true;
  assert.equal(file.check()?.state, 'stale');
  assert.equal(file.current, 'first');
  broken = false;
  assert.equal(file.check()?.state, 'reloaded');
  assert.equal(file.current, 'second');
  assert.equal(reads, 3);
});

test('a graph replaced during its read keeps the previous graph until a stable read', () => {
  let identity = 'first';
  let race = false;
  const file = new GraphFile(
    'unused',
    () => {
      const value = identity;
      if (race) identity = 'third';
      return value;
    },
    () => identity,
  );
  identity = 'second';
  race = true;
  assert.equal(file.check()?.state, 'stale');
  assert.equal(file.current, 'first');
  race = false;
  assert.equal(file.check()?.state, 'reloaded');
  assert.equal(file.current, 'third');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, unlinkSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { GraphFile } from '../dist/graph-file.js';

async function fixture(opts: { pinned?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-mcp-reload-'));
  const path = join(dir, 'graph.json');
  const write = (sync: number, name = 'Original action') => {
    writeFileSync(
      path,
      JSON.stringify({
        nodes: [
          { id: 'app::action', name, kind: 'function', tags: [] },
          {
            id: 'app::test',
            name: 'action test',
            kind: 'test',
            tags: [],
            test: { level: 'unit', runner: 'node:test', file: 'action.test.ts', suite: [] },
          },
        ],
        edges: [],
        meta: { sync, generatedAt: `2026-01-0${sync}T00:00:00Z` },
      }),
    );
  };
  write(1);
  const { server } = createMcpServer(path, { tools: 'all', ...opts });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'graph-file-test', version: '0' });
  await server.connect(b);
  await client.connect(a);
  return {
    path,
    dir,
    server,
    client,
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

test('two scratch ingests both at sync 1 name their different written times when reloaded', async () => {
  const f = await fixture();
  try {
    const cli = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));
    const ingest = (label: string) => {
      const dir = join(f.dir, label);
      mkdirSync(dir);
      const source = join(dir, 'source');
      mkdirSync(source);
      writeFileSync(join(source, 'action.ts'), `export function ${label}Action() { return true; }`);
      const path = join(dir, 'graph.json');
      execFileSync(process.execPath, [cli, 'ingest', source, '--repo', 'app', '--out', path], { cwd: dir });
      const data = JSON.parse(readFileSync(path, 'utf8'));
      assert.equal(data.meta.sync, 1);
      copyFileSync(path, f.path);
      return data.meta;
    };
    const first = ingest('first');
    await f.call('search_graph', { query: 'firstAction' });
    const second = ingest('second');
    assert.notEqual(first.generatedAt, second.generatedAt);
    const next = await f.call('search_graph', { query: 'secondAction' });
    assert.match(next.text, /secondAction/);
    assert.ok(next.text.includes(`sync:1 written ${first.generatedAt}`));
    assert.ok(next.text.includes(`sync:1 written ${second.generatedAt}`));
    assert.doesNotMatch(next.text, /sync:1 → sync:1/);
  } finally {
    await f.close();
  }
});

test('equal sync and write time name a differing writer, or say the recorded identity is unchanged', async () => {
  const f = await fixture();
  try {
    const data = JSON.parse(readFileSync(f.path, 'utf8'));
    data.meta.farsight = { version: '1.0.0', built: '2026-01-01T01:00:00Z' };
    writeFileSync(f.path, JSON.stringify(data));
    const next = await f.call('search_graph', { query: 'Original' });
    assert.match(next.text, /sync:1 writer build/);
    assert.match(next.text, /2026-01-01T01:00:00Z/);
    data.nodes[0].name = 'Replacement action';
    writeFileSync(f.path, JSON.stringify(data));
    const same = await f.call('search_graph', { query: 'Replacement' });
    assert.match(same.text, /reloaded graph file: sync:1/);
    assert.match(same.text, /recorded snapshot number and write time are unchanged/);
    assert.doesNotMatch(same.text, /sync:1 → sync:1/);
  } finally {
    await f.close();
  }
});

test('CSV bytes stay unchanged after a reload and during an incomplete write', async () => {
  const f = await fixture();
  try {
    const before = await f.call('test_coverage', { matrix: 'csv' });
    f.write(2);
    const after = await f.call('test_coverage', { matrix: 'csv' });
    assert.equal(after.text, before.text);
    assert.equal((after.result._meta as any).graphCurrency.state, 'reloaded');
    writeFileSync(f.path, '{');
    const stale = await f.call('test_coverage', { matrix: 'csv' });
    assert.equal(stale.text, before.text);
    assert.equal((stale.result._meta as any).graphCurrency.state, 'stale');
  } finally {
    await f.close();
  }
});

test('a machine-readable CSV is never clipped by a prose answer budget', async () => {
  const f = await fixture();
  try {
    const data = JSON.parse(readFileSync(f.path, 'utf8'));
    data.edges.push({
      id: 'covers-action',
      kind: 'covers',
      from: 'app::test',
      to: 'app::action',
      meta: { evidence: 'declared' },
    });
    for (let n = 0; n < 40; n++) {
      const id = `app::flow${n}`;
      data.nodes.push({ id, kind: 'flow', name: `Manage orders ${n}`, tags: [] });
      data.edges.push({ id: `walk${n}`, kind: 'renders', from: id, to: 'app::action' });
    }
    writeFileSync(f.path, JSON.stringify(data));
    const complete = await f.call('test_coverage', { matrix: 'csv' });
    assert.match(complete.text, /^flow_id,/);
    assert.ok(complete.text.length > 2000);
    const small = await f.client.callTool({ name: 'test_coverage', arguments: { matrix: 'csv', budget: 500 } });
    assert.equal((small.content as { text: string }[]).map((c) => c.text).join('\n'), complete.text);
  } finally {
    await f.close();
  }
});

test('a frozen impact-tests document remains byte-identical to a fresh process at the same graph', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-10T00:00:00Z') });
  const f = await fixture();
  try {
    const args = { node_id: 'app::action', format: 'impact-tests' };
    f.write(2);
    const expected = await import('../dist/run.js').then(async ({ createMcpServer }) => {
      const { server } = createMcpServer(f.path, { tools: 'all' });
      const [a, b] = InMemoryTransport.createLinkedPair();
      const peer = new Client({ name: 'frozen-reference', version: '0' });
      try {
        await server.connect(b);
        await peer.connect(a);
        return (await peer.callTool({ name: 'impact_of', arguments: args })).content as { text: string }[];
      } finally {
        await peer.close();
        await server.close();
      }
    });
    const actual = await f.call('impact_of', args);
    assert.equal(actual.text, expected.map((c) => c.text).join('\n'));
    assert.match(actual.text, /"schema": "farsight-impact-tests v1"/);
    assert.equal((actual.result._meta as any).graphCurrency.state, 'reloaded');
  } finally {
    await f.close();
  }
});

test('the context resource reloads graph facts and names a deleted or incomplete graph as stale', async () => {
  const f = await fixture();
  try {
    f.write(2, 'Replacement action');
    const next = await f.client.readResource({ uri: 'farsight://context' });
    assert.match((next.contents[0] as { text: string }).text, /reloaded.*sync:1.*sync:2/);
    assert.match((next.contents[0] as { text: string }).text, /<farsight-context sync=2 /);
    assert.equal((next._meta as any).graphCurrency.loaded.sync, 2);
    unlinkSync(f.path);
    const stale = await f.client.readResource({ uri: 'farsight://context' });
    assert.match((stale.contents[0] as { text: string }).text, /stale.*sync:2/);
    assert.match((await f.call('search_graph', { query: 'Replacement' })).text, /stale/);
    f.write(3, 'Recovered action');
    const recovered = await f.client.readResource({ uri: 'farsight://context' });
    assert.match((recovered.contents[0] as { text: string }).text, /reloaded.*sync:2.*sync:3/);
  } finally {
    await f.close();
  }
});

test('a pinned MCP session never follows the file and refuses either refresh mode', async () => {
  const f = await fixture({ pinned: true });
  try {
    f.write(2, 'Replacement action');
    const before = readFileSync(f.path, 'utf8');
    const out = await f.call('search_graph', { query: 'Original' });
    assert.match(out.text, /Original action/);
    assert.doesNotMatch(out.text, /reloaded|stale/);
    for (const args of [{}, { reload: true }]) {
      assert.match((await f.call('refresh_graph', args)).text, /pinned/);
      assert.equal(readFileSync(f.path, 'utf8'), before);
    }
    assert.match(
      ((await f.client.readResource({ uri: 'farsight://context' })).contents[0] as { text: string }).text,
      /sync=1 /,
    );
  } finally {
    await f.close();
  }
});

test('a reload notice is delivered on the first prose item only, and survives a handler error', async () => {
  const f = await fixture();
  try {
    f.server.registerTool('throwing_test', { title: 'Test exception' }, async () => {
      throw new Error('test failure');
    });
    f.server.registerTool('two_parts_test', { title: 'Test two parts' }, async () => ({
      content: [
        { type: 'text', text: 'first part' },
        { type: 'text', text: 'second part' },
      ],
    }));
    f.write(2);
    assert.equal((await f.client.callTool({ name: 'throwing_test', arguments: {} })).isError, true);
    const next = await f.call('two_parts_test');
    assert.equal(next.text.match(/reloaded graph/g)?.length, 1);
    assert.doesNotMatch((await f.call('search_graph', { query: 'Original' })).text, /reloaded/);
    f.write(3);
    assert.equal((await f.call('two_parts_test')).text.match(/reloaded graph/g)?.length, 1);
  } finally {
    await f.close();
  }
});

test('default refresh clears old expansion text and adds no reload notice to the next call', async () => {
  const f = await fixture();
  try {
    const root = join(f.dir, 'source');
    mkdirSync(root);
    writeFileSync(join(root, 'action.ts'), 'export function refreshedAction() { return true; }');
    const data = JSON.parse(readFileSync(f.path, 'utf8'));
    data.roots = { app: root };
    for (let n = 0; n < 100; n++)
      data.nodes.push({
        id: `app::old${n}`,
        name: `Old action ${n} with a long requirement that keeps this result above the smallest supported answer budget`,
        kind: 'function',
        tags: [],
      });
    writeFileSync(f.path, JSON.stringify(data));
    const list = await f.client.callTool({ name: 'search_graph', arguments: { query: 'Old action', budget: 500 } });
    assert.ok(!list.isError);
    const handle = (list.content as { text: string }[])
      .map((c) => c.text)
      .join('\n')
      .match(/cut:\d+/)?.[0];
    assert.ok(handle);
    await f.call('refresh_graph');
    assert.doesNotMatch((await f.call('search_graph', { query: 'refreshedAction' })).text, /reloaded/);
    const expanded = await f.call('expand', { ids: [handle] });
    assert.doesNotMatch(expanded.text, /Old action \d/);
  } finally {
    await f.close();
  }
});

test('an async answer keeps its starting graph when a concurrent call reloads the file', async () => {
  let release!: () => void;
  let arrived!: () => void;
  const started = new Promise<void>((r) => {
    arrived = r;
  });
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const http = createServer(async (_req, res) => {
    arrived();
    await gate;
    res.setHeader('Content-Type', 'application/json');
    res.end('{"v":4,"entries":{}}');
  });
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const port = (http.address() as { port: number }).port;
  const f = await fixture();
  try {
    const data = JSON.parse(readFileSync(f.path, 'utf8'));
    data.nodes[0].kind = 'component';
    data.nodes[0].loc = { repo: 'app', path: 'screen.tsx', line: 1 };
    data.nodes.push({ id: 'app::guard', name: 'Original requirement', kind: 'guard', tags: [] });
    data.edges = [{ id: 'guard', kind: 'guards', from: 'app::guard', to: 'app::action' }];
    data.meta.stories = {
      app: {
        storybooks: [
          {
            configDir: '.storybook',
            root: '.',
            url: `http://127.0.0.1:${port}`,
            urlFrom: 'config',
            source: 'config',
            globs: [],
          },
        ],
        files: 0,
        stories: 0,
        components: 0,
        unresolved: [],
      },
    };
    writeFileSync(f.path, JSON.stringify(data));
    const pending = f.call('describe_node', { node_id: 'app::action' });
    await started;
    f.write(3, 'Replacement action');
    const newer = await f.call('search_graph', { query: 'Replacement' });
    assert.match(newer.text, /Replacement action/);
    release();
    const older = await pending;
    assert.match(older.text, /Original requirement/);
    assert.doesNotMatch(older.text, /Replacement action/);
    assert.equal((older.result._meta as any).graphCurrency.loaded.sync, 1);
  } finally {
    release();
    await f.close();
    await new Promise<void>((resolve, reject) => http.close((err) => (err ? reject(err) : resolve())));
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

test('a save accepts only the identity captured at save time, so a later external write is reloaded', () => {
  let identity = 'original';
  const file = new GraphFile(
    'unused',
    () => identity,
    () => identity,
  );
  identity = 'ours';
  const savedIdentity = identity;
  identity = 'external';
  file.accept('ours', savedIdentity);
  assert.equal(file.check()?.state, 'reloaded');
  assert.equal(file.current, 'external');
});

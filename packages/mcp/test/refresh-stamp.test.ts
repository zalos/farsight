import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SnapshotDb, GraphStore, buildInfo } from '@farsight/core';
import { createMcpServer } from '../dist/run.js';

const cli = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));

async function fixture(extraSource?: 'openapi' | 'design' | 'work') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'farsight-refresh-stamp-')));
  const root = join(dir, 'source');
  mkdirSync(root);
  const file = join(root, 'actions.ts');
  writeFileSync(file, 'export function reviewOrder() { return true; }\n');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = () => {
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      'commit',
      '-qm',
      'test: generic action fixture\n\nCo-Authored-By: Codex <noreply@openai.com>',
    );
    return git('rev-parse', 'HEAD');
  };
  commit();
  const path = join(dir, 'graph.json');
  execFileSync(process.execPath, [cli, 'ingest', root, '--repo', 'shop', '--out', path], { cwd: dir });
  const read = () => JSON.parse(readFileSync(path, 'utf8'));
  let before = read();
  if (extraSource) {
    writeFileSync(
      join(dir, 'contract.json'),
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Shared contract', version: '1' },
        paths: { '/orders': { get: { operationId: 'listOrders', responses: { '200': { description: 'Orders' } } } } },
      }),
    );
    writeFileSync(
      join(dir, '.farsight', 'settings.json'),
      JSON.stringify({
        sources: [
          { id: 'shop', name: 'shop', type: 'local', path: root, enabled: true },
          { id: 'contract', name: 'Shared contract', type: extraSource, path: 'contract.json', enabled: true },
        ],
      }),
    );
    const store = GraphStore.load(path);
    store.addFragment({
      repo: 'contract',
      nodes: [
        {
          id: 'contract::GET /orders',
          kind: 'route',
          name: 'GET /orders',
          tags: [],
          loc: { repo: 'contract', path: 'contract.json', line: 1 },
        },
      ],
      edges: [],
    });
    const db = new SnapshotDb(join(dir, '.farsight', 'farsight.db'));
    try {
      db.write(store, { commit: before.meta.commit });
    } finally {
      db.close();
    }
    store.save(path);
    before = read();
  }
  writeFileSync(
    file,
    'export function reviewOrder() { return true; }\nexport function approveOrder() { return reviewOrder(); }\n',
  );
  const head = commit();
  const dbPath = join(dir, '.farsight', 'farsight.db');
  const { server } = createMcpServer(path, { tools: 'all' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'refresh-stamp-test', version: '0' });
  await server.connect(b);
  await client.connect(a);
  return {
    dir,
    root,
    path,
    dbPath,
    before,
    head,
    read,
    call: async (name: string, args = {}) => {
      const result = await client.callTool({ name, arguments: { budget: 100_000, ...args } });
      assert.ok(!result.isError, JSON.stringify(result));
      return (result.content as { text: string }[]).map((c) => c.text).join('\n');
    },
    close: async () => {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function status(f: Awaited<ReturnType<typeof fixture>>) {
  const server = createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ farsight: buildInfo(), graph: f.read().meta }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  try {
    return await new Promise<{ code: number; text: string }>((resolve) =>
      execFile(
        process.execPath,
        [cli, 'status', '--port', String(port), '--graph', f.path],
        { cwd: f.dir },
        (error, out, err) => resolve({ code: Number(error?.code ?? 0), text: out + err }),
      ),
    );
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('MCP re-ingest records the new source commit and sync in the file, process and snapshot row', async () => {
  const f = await fixture();
  try {
    const out = await f.call('refresh_graph');
    const disk = f.read();
    assert.equal(disk.meta.sync, 2);
    assert.equal(disk.meta.commit, f.head);
    assert.notEqual(disk.meta.commit, f.before.meta.commit);
    assert.notEqual(disk.meta.digest, f.before.meta.digest);
    assert.ok(disk.meta.tz);
    assert.deepEqual(disk.meta.farsight, buildInfo());
    assert.match(out, /snapshot recorded: sync:2/);
    assert.ok(out.includes(f.head));
    const overview = await f.call('graph_overview');
    assert.match(overview, /sync:2/);
    assert.match(await f.call('search_graph', { query: 'approveOrder' }), /approveOrder/);
    const db = new SnapshotDb(f.dbPath);
    try {
      const ref = db.snapshotRef(2);
      assert.equal(ref.commit, disk.meta.commit);
      assert.equal(ref.digest, disk.meta.digest);
      assert.equal(ref.tz, disk.meta.tz);
      const saved = db.read(2).store.toJSON();
      assert.deepEqual(saved.nodes, disk.nodes);
      assert.deepEqual(saved.edges, disk.edges);
      assert.deepEqual(saved.meta.farsight, disk.meta.farsight);
      const sql = new DatabaseSync(f.dbPath, { readOnly: true });
      try {
        assert.equal(
          sql.prepare('SELECT commit_sha FROM snapshot_source WHERE sync = 2 AND name = ?').get('shop')?.commit_sha,
          f.head,
        );
      } finally {
        sql.close();
      }
    } finally {
      db.close();
    }
  } finally {
    await f.close();
  }
});

test('a refresh without history never stamps a sync lower than the loaded graph', async () => {
  const f = await fixture();
  try {
    rmSync(join(f.dir, '.farsight'), { recursive: true });
    const out = await f.call('refresh_graph');
    assert.ok(f.read().meta.sync > f.before.meta.sync);
    assert.equal(f.read().meta.commit, f.head);
    assert.match(out, /history.*loaded sync:1/);
    const db = new SnapshotDb(f.dbPath);
    try {
      assert.equal(db.list(10).length, 1);
    } finally {
      db.close();
    }
  } finally {
    await f.close();
  }
});

for (const type of ['openapi', 'design', 'work'] as const) {
  test(`refresh does not drop an enabled ${type} source or record a partial workspace`, async () => {
    const f = await fixture(type);
    try {
      assert.equal((await status(f)).code, 0);
      const out = await f.call('refresh_graph');
      const disk = f.read();
      assert.equal(disk.meta.sync, f.before.meta.sync);
      assert.deepEqual(disk.nodes, f.before.nodes);
      assert.deepEqual(disk.edges, f.before.edges);
      assert.deepEqual(disk.sources, f.before.sources);
      assert.deepEqual(disk.roots, f.before.roots);
      assert.equal(disk.meta.generatedAt, f.before.meta.generatedAt);
      assert.equal(disk.meta.refresh.state, 'partial');
      assert.match(out, /Shared contract/);
      assert.doesNotMatch(out, /snapshot recorded:/);
      const db = new SnapshotDb(f.dbPath);
      try {
        assert.equal(db.list(1)[0]!.sync, f.before.meta.sync);
      } finally {
        db.close();
      }
      const checked = await status(f);
      assert.equal(checked.code, 1);
      assert.match(checked.text, /Shared contract/);
    } finally {
      await f.close();
    }
  });
}

test('a missing root keeps the last graph and sync, marks refresh incomplete, and recovers on a full read', async () => {
  const f = await fixture();
  try {
    rmSync(f.root, { recursive: true });
    const out = await f.call('refresh_graph');
    const disk = f.read();
    assert.equal(disk.meta.sync, f.before.meta.sync);
    assert.deepEqual(disk.nodes, f.before.nodes);
    assert.equal(disk.meta.refresh.state, 'partial');
    assert.match(out, /shop/);
    const db = new SnapshotDb(f.dbPath);
    try {
      assert.equal(db.list(1)[0]!.sync, f.before.meta.sync);
    } finally {
      db.close();
    }
    assert.equal((await status(f)).code, 1);
    mkdirSync(f.root);
    writeFileSync(join(f.root, 'actions.ts'), 'export function recoveredAction() { return true; }');
    await f.call('refresh_graph');
    assert.equal(f.read().meta.refresh, undefined);
    assert.ok(f.read().nodes.some((n: { name: string }) => n.name === 'recoveredAction'));
    assert.equal((await status(f)).code, 0);
  } finally {
    await f.close();
  }
});

test('a workspace commit takes precedence while each code source retains its own commit', async () => {
  const f = await fixture();
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: f.dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    writeFileSync(join(f.dir, 'workspace.txt'), 'workspace fixture');
    git('add', 'workspace.txt');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      'commit',
      '-qm',
      'test: workspace fixture\n\nCo-Authored-By: Codex <noreply@openai.com>',
    );
    const workspaceHead = git('rev-parse', 'HEAD');
    assert.notEqual(workspaceHead, f.head);
    const second = join(f.dir, 'second');
    mkdirSync(second);
    writeFileSync(join(second, 'second.ts'), 'export function secondAction() { return true; }');
    const data = f.read();
    data.roots.second = second;
    writeFileSync(f.path, JSON.stringify(data));
    // A fresh process starts with both roots; the first process predates this deliberate fixture change.
    const { server } = createMcpServer(f.path, { tools: 'all' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const peer = new Client({ name: 'multi-source', version: '0' });
    try {
      await server.connect(b);
      await peer.connect(a);
      const result = await peer.callTool({ name: 'refresh_graph', arguments: {} });
      assert.ok(!result.isError);
      assert.equal(f.read().meta.commit, workspaceHead);
      assert.ok(f.read().nodes.some((n: { name: string }) => n.name === 'secondAction'));
      const sql = new DatabaseSync(f.dbPath, { readOnly: true });
      try {
        assert.equal(
          sql
            .prepare('SELECT commit_sha FROM snapshot_source WHERE sync = ? AND name = ?')
            .get(f.read().meta.sync, 'shop')?.commit_sha,
          f.head,
        );
      } finally {
        sql.close();
      }
    } finally {
      await peer.close();
      await server.close();
    }
  } finally {
    await f.close();
  }
});

test('a locked history names the error and makes status fail without borrowing a sync', async () => {
  const f = await fixture();
  const sql = new DatabaseSync(f.dbPath);
  sql.exec('BEGIN EXCLUSIVE');
  try {
    const out = await f.call('refresh_graph');
    assert.match(out, /snapshot not recorded.*locked/i);
    assert.equal(f.read().meta.sync, undefined);
    assert.equal(f.read().meta.refresh.state, 'unrecorded');
    const checked = await status(f);
    assert.equal(checked.code, 1);
    assert.match(checked.text, /history.*locked/i);
  } finally {
    sql.exec('ROLLBACK');
    sql.close();
    await f.close();
  }
});

test('a disabled standalone source permits a complete code-only refresh', async () => {
  const f = await fixture('openapi');
  try {
    const path = join(f.dir, '.farsight', 'settings.json');
    const settings = JSON.parse(readFileSync(path, 'utf8'));
    settings.sources[1].enabled = false;
    writeFileSync(path, JSON.stringify(settings));
    const out = await f.call('refresh_graph');
    assert.match(out, /snapshot recorded:/);
    assert.ok(f.read().meta.sync > f.before.meta.sync);
    assert.equal(f.read().meta.refresh, undefined);
    assert.equal((await status(f)).code, 0);
  } finally {
    await f.close();
  }
});

test('the real --as-of MCP session refuses refresh without writing the graph or history', async () => {
  const f = await fixture();
  const peer = new Client({ name: 'pinned-refresh', version: '0' });
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
    await peer.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [cli, 'mcp', '--as-of', 'sync:1', '--graph', f.path],
        cwd: f.dir,
        stderr: 'ignore',
        env: { ...env, FARSIGHT_TOOLS: 'all' },
      }),
    );
    const pinned = join(f.dir, '.farsight', 'graph@sync-1.json');
    const pinnedBefore = readFileSync(pinned, 'utf8');
    const currentBefore = readFileSync(f.path, 'utf8');
    for (const args of [{}, { reload: true }]) {
      const out = await peer.callTool({ name: 'refresh_graph', arguments: args });
      assert.match((out.content as { text: string }[]).map((c) => c.text).join('\n'), /pinned/);
    }
    assert.equal(readFileSync(pinned, 'utf8'), pinnedBefore);
    assert.equal(readFileSync(f.path, 'utf8'), currentBefore);
    const db = new SnapshotDb(f.dbPath);
    try {
      assert.equal(db.list(1)[0]!.sync, 1);
    } finally {
      db.close();
    }
  } finally {
    await peer.close();
    await f.close();
  }
});

test('a plain scratch ingest --out stays current even when the output folder has no history database', async () => {
  const f = await fixture();
  try {
    const cwd = join(f.dir, 'scratch');
    const outDir = join(f.dir, 'export');
    mkdirSync(cwd);
    mkdirSync(outDir);
    const path = join(outDir, 'graph.json');
    execFileSync(process.execPath, [cli, 'ingest', f.root, '--repo', 'shop', '--out', path], { cwd });
    const read = () => JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(read().meta.sync, 1);
    assert.equal(existsSync(join(outDir, '.farsight', 'farsight.db')), false);
    assert.equal((await status({ ...f, path, read })).code, 0);
  } finally {
    await f.close();
  }
});

for (const mode of ['new source', 'disabled code source', 'invalid settings'] as const) {
  test(`refresh keeps the earlier graph when source declarations changed: ${mode}`, async () => {
    const f = await fixture();
    try {
      const path = join(f.dir, '.farsight', 'settings.json');
      const source = {
        id: 'shop',
        name: 'shop',
        type: 'local',
        path: f.root,
        enabled: mode !== 'disabled code source',
      };
      writeFileSync(
        path,
        mode === 'invalid settings'
          ? '{'
          : JSON.stringify({
              sources: [
                source,
                ...(mode === 'new source'
                  ? [{ id: 'archive', name: 'archive', type: 'local', path: 'archive', enabled: true }]
                  : []),
              ],
            }),
      );
      const out = await f.call('refresh_graph');
      assert.match(out, /Refresh was not completed/);
      assert.equal(f.read().meta.sync, f.before.meta.sync);
      assert.deepEqual(f.read().nodes, f.before.nodes);
      assert.equal((await status(f)).code, 1);
    } finally {
      await f.close();
    }
  });
}

test('MCP-only preferences without source declarations do not block a complete root refresh', async () => {
  const f = await fixture();
  try {
    writeFileSync(join(f.dir, '.farsight', 'settings.json'), JSON.stringify({ mcp: { tools: 'all' } }));
    assert.match(await f.call('refresh_graph'), /snapshot recorded: sync:2/);
    assert.equal((await status(f)).code, 0);
  } finally {
    await f.close();
  }
});

test('a refresh outside Git records a sync but says the source commit was not recorded', async () => {
  const f = await fixture();
  try {
    rmSync(join(f.root, '.git'), { recursive: true });
    const out = await f.call('refresh_graph');
    assert.equal(f.read().meta.sync, 2);
    assert.equal(f.read().meta.commit, undefined);
    assert.match(out, /commit not recorded/);
    const db = new SnapshotDb(f.dbPath);
    try {
      assert.equal(db.snapshotRef(2).commit, undefined);
    } finally {
      db.close();
    }
  } finally {
    await f.close();
  }
});

test('unwritable history leaves fresh facts with an explicit warning and no old sync stamp', async () => {
  const f = await fixture();
  try {
    rmSync(join(f.dir, '.farsight'), { recursive: true });
    writeFileSync(join(f.dir, '.farsight'), 'history unavailable');
    const out = await f.call('refresh_graph');
    const disk = f.read();
    assert.equal(disk.meta.sync, undefined);
    assert.equal(disk.meta.digest, undefined);
    assert.ok(disk.nodes.some((n: { name: string }) => n.name === 'approveOrder'));
    assert.match(out, /snapshot not recorded/);
    assert.doesNotMatch(out, /snapshot recorded:/);
    assert.match(await f.call('search_graph', { query: 'approveOrder' }), /approveOrder/);
  } finally {
    await f.close();
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SnapshotDb, buildInfo } from '@farsight/core';
import { createMcpServer } from '../dist/run.js';

const cli = fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url));

async function fixture() {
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
  const before = read();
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

test('a refresh without history starts a new snapshot instead of copying an old sync', async () => {
  const f = await fixture();
  try {
    rmSync(join(f.dir, '.farsight'), { recursive: true });
    const out = await f.call('refresh_graph');
    assert.equal(f.read().meta.sync, 1);
    assert.equal(f.read().meta.commit, f.head);
    assert.match(out, /snapshot recorded: sync:1/);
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

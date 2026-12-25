import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

test('CLI impact prints reference-only use separately from execution, in both directions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-reference-cli-'));
  const graph = join(dir, 'graph.json');
  const nodes = ['save', 'registry'].map((name) => ({ id: `orders::${name}`, name, kind: 'function', tags: [] }));
  writeFileSync(
    graph,
    JSON.stringify({
      nodes,
      edges: [{ id: 'ref', from: nodes[1]!.id, to: nodes[0]!.id, kind: 'references' }],
      meta: {},
    }),
  );
  try {
    const run = (id: string, direction: string) => {
      const result = spawnSync(process.execPath, [cli, 'impact', id, '--graph', graph, '--direction', direction], {
        cwd: dir,
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    const upstream = run('orders::save', 'upstream');
    assert.match(upstream, /referenced, no direct caller/);
    assert.match(upstream, /referenced by\n.*registry/);
    assert.doesNotMatch(upstream, /nothing in this graph uses it|hop 1/);
    const downstream = run('orders::registry', 'downstream');
    assert.match(downstream, /references, no direct calls/);
    assert.doesNotMatch(downstream, /hop 1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fairFixture } from '../../core/test/fixtures/fair-walk.ts';

test('4: summary-only journey responses omit cut arrays; detailed responses bound previews but keep full scoped counts', async () => {
  const f = fairFixture(1500),
    dir = mkdtempSync(join(tmpdir(), 'journey-payload-')),
    file = join(dir, 'graph.json');
  writeFileSync(file, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const port = await new Promise<number>((resolve) => {
    const p = createServer();
    p.listen(0, '127.0.0.1', () => {
      const n = (p.address() as any).port;
      p.close(() => resolve(n));
    });
  });
  const module = new URL('../dist/index.js', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const {serveGraph}=await import(${JSON.stringify(module)});serveGraph(${JSON.stringify(file)},${port},${JSON.stringify(dir)})`,
    ],
    { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/journey?entry=${encodeURIComponent(f.flow)}&steps=0`);
        if (r.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(ready);
    const read = async (steps: number) =>
      (await fetch(`http://127.0.0.1:${port}/api/journey?entry=${encodeURIComponent(f.flow)}&steps=${steps}`)).json();
    const small = await read(0),
      full = await read(1);
    assert.equal(small.cutPoints, undefined);
    assert.ok(small.summary.segments.every((s: any) => s.cutPoints === undefined));
    assert.ok(full.cutPoints.length <= 32);
    assert.ok(full.summary.segments.reduce((n: number, s: any) => n + (s.cutPoints?.length ?? 0), 0) <= 32);
    assert.equal(full.cutSummary.total.n, full.summary.counts.cutPoints);
    assert.equal(
      full.cutSummary.groups.reduce((n: number, g: any) => n + g.counted.n, 0),
      full.cutSummary.total.n,
    );
    assert.ok(full.cutSummary.total.n > 32);
    const preview = await (await fetch(`http://127.0.0.1:${port}${small.cutPreviewUrl}`)).json();
    assert.equal(preview.steps, undefined);
    assert.ok(preview.cutPoints.length <= 32);
    assert.equal(preview.cutSummary.shown.n, 32);
  } finally {
    child.kill();
    await new Promise((r) => child.once('exit', r));
    rmSync(dir, { recursive: true, force: true });
  }
});

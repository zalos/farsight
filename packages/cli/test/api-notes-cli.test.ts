import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { apiReviewFixture } from '../../core/test/fixtures/api-review.ts';

function run(f: ReturnType<typeof apiReviewFixture>, flags: string[] = [], gateTiers: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'farsight-api-notes-'));
  const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
  try {
    writeFileSync(
      join(cwd, 'graph.json'),
      JSON.stringify({ version: 1, roots: { app: cwd }, nodes: f.nodes, edges: f.edges, meta: {} }),
    );
    writeFileSync(join(cwd, 'api.json'), JSON.stringify(f.doc));
    writeFileSync(join(cwd, 'farsight.config.json'), JSON.stringify({ gateTiers }));
    return spawnSync(
      process.execPath,
      [
        cli,
        'api',
        'diff',
        '--spec',
        'api.json',
        '--repo',
        'app',
        ...(flags.length ? flags : ['--strict']),
        '--format',
        'json',
      ],
      { cwd, encoding: 'utf8' },
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('technical guard notes no longer fail plain or notes-only strict, and unmatched tier keys print in JSON', () => {
  for (const flags of [[], ['--strict=notes']]) {
    const r = run(apiReviewFixture(), flags, { unknownCheck: 'technical' });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.counts.drift, 0);
    assert.equal(doc.policy.metrics.advisoryNotes.n, 2);
    assert.ok(doc.notes.some((n: { kind: string }) => n.kind === 'gate-tier-unmatched'));
  }
});

test('business/policy differences and a spec-named missing guard still fail strict at every tier', () => {
  for (const tier of ['business', 'policy'] as const) assert.equal(run(apiReviewFixture(tier)).status, 1);
  for (const tier of ['technical', 'business', 'policy'] as const) {
    const f = apiReviewFixture(tier);
    f.doc.paths!['/orders']!.post = { 'x-guards': ['requireApproval'] };
    assert.equal(run(f).status, 1);
  }
});

test('one-hop body validation stops failing strict; two-hop and undeclared-body differences still fail', () => {
  assert.equal(run(apiReviewFixture('technical', 1)).status, 0);
  assert.equal(run(apiReviewFixture('technical', 2)).status, 1);
  const undeclared = apiReviewFixture('technical', 0);
  delete (undeclared.doc.paths!['/orders']!.post as { requestBody?: unknown }).requestBody;
  assert.equal(run(undeclared).status, 1);
});

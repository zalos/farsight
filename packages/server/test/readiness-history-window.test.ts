import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SnapshotDb } from '@farsight/core';
import { readinessOf } from '../dist/readiness.js';
import { evidenceFixture, OLD, HEAD } from '../../core/test/fixtures/evidence-freshness.ts';

test('commits since green is unknown until stored history reaches the run, then counts touching commits', () => {
  const ws = mkdtempSync(join(tmpdir(), 'farsight-readiness-window-'));
  mkdirSync(join(ws, '.farsight'));
  const db = new SnapshotDb(join(ws, '.farsight/farsight.db'));
  const middle = 'b'.repeat(40);
  const { index, tree } = evidenceFixture('changed', false);
  const brief = () => readinessOf(index, tree, 'orders', ws).brief!.rows[0]!;
  try {
    db.writeCommits('shop', [
      { sha: HEAD, at: '2026-12-03T00:00:00Z', parents: [middle], files: [{ path: 'orders.tsx', status: 'M' }] },
    ]);
    assert.equal(brief().commitsSince, null, 'having recent history does not prove a zero or a complete range');
    db.writeCommits('shop', [{ sha: OLD, at: '2026-12-01T00:00:00Z' }]);
    assert.equal(brief().commitsSince, null, 'a missing parent between the two commits stays unknown');
    db.writeCommits('shop', [
      { sha: middle, at: '2026-12-02T00:00:00Z', parents: [OLD], files: [{ path: 'other.ts', status: 'M' }] },
    ]);
    assert.equal(brief().commitsSince, 1, 'counts only distinct commits touching this journey');
    const current = evidenceFixture('unchanged', false);
    assert.equal(readinessOf(current.index, current.tree, 'orders', ws).brief!.rows[0]!.commitsSince, 0);
  } finally {
    db.close();
    rmSync(ws, { recursive: true, force: true });
  }
});

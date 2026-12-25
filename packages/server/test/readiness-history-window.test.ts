import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SnapshotDb, buildIndex, setFreshnessMeta } from '@farsight/core';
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

test('a merge range counts both parents once and shares its history read across journeys', () => {
  const ws = mkdtempSync(join(tmpdir(), 'farsight-readiness-merge-'));
  mkdirSync(join(ws, '.farsight'));
  const db = new SnapshotDb(join(ws, '.farsight/farsight.db'));
  const f = evidenceFixture('changed', false);
  const flow = [...f.index.byId.values()].find((n) => n.kind === 'flow')!;
  const flow2 = {
    ...flow,
    id: `${flow.id}-second`,
    name: 'Review another order',
    design: { ...flow.design!, id: 'second-order' },
  };
  const index = buildIndex(
    [...f.index.byId.values(), flow2],
    [...f.index.out.values()].flat().concat({ id: 'second-screen', kind: 'renders', from: flow2.id, to: f.page }),
  );
  setFreshnessMeta(index, { commit: HEAD, sync: 3, repos: { shop: { files: 1, sourceHash: 'current' } } });
  const row = f.tree.storylines[0]!.journeys[0]!;
  f.tree.storylines[0]!.journeys.push({ ...row, nodeId: flow2.id, id: 'second-order', name: flow2.name });
  const original = SnapshotDb.prototype.commitsSince;
  let reads = 0,
    parentReads = 0;
  SnapshotDb.prototype.commitsSince = function (repo, since) {
    reads++;
    return original.call(this, repo, since).map((row) => {
      const parents = row.parents;
      return {
        ...row,
        get parents() {
          parentReads++;
          return parents;
        },
      };
    });
  };
  try {
    const left = 'b'.repeat(40),
      right = 'd'.repeat(40);
    db.writeCommits('shop', [
      { sha: OLD, at: '2026-12-01T00:00:00Z' },
      { sha: left, at: '2026-12-02T00:00:00Z', parents: [OLD], files: [{ path: 'orders.tsx', status: 'M' }] },
      { sha: right, at: '2026-12-02T12:00:00Z', parents: [OLD], files: [{ path: 'orders.tsx', status: 'M' }] },
      { sha: HEAD, at: '2026-12-03T00:00:00Z', parents: [left, right], files: [{ path: 'orders.tsx', status: 'M' }] },
    ]);
    const brief = readinessOf(index, f.tree, 'orders', ws).brief!;
    assert.deepEqual(
      brief.rows.map((r) => r.commitsSince),
      [3, 3],
    );
    assert.equal(reads, 1, 'one stored history read per repo, shared by the same run/head range');
    assert.ok(parentReads <= 5, 'the same ancestry is walked once for the shared run/head range');
  } finally {
    SnapshotDb.prototype.commitsSince = original;
    db.close();
    rmSync(ws, { recursive: true, force: true });
  }
});

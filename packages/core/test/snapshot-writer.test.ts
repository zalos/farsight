import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GraphStore, SnapshotDb, buildInfo, currencyAdvice } from '../dist/index.js';

test('every snapshot writer stamps its build in both the store and the recorded metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-snapshot-writer-'));
  const db = new SnapshotDb(join(dir, 'history.db'));
  try {
    const store = new GraphStore();
    store.meta.farsight = { version: '0.0.0', built: '2020-01-01T00:00:00Z' };
    const ref = db.write(store);
    assert.deepEqual(store.meta.farsight, buildInfo());
    assert.deepEqual(db.read(ref.sync).store.meta.farsight, buildInfo());
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a history written beside a relocated graph continues after its prior sync identifier', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-snapshot-floor-'));
  const db = new SnapshotDb(join(dir, 'history.db'));
  try {
    const store = new GraphStore();
    assert.equal(db.write(store, { afterSync: 40 }).sync, 41);
    assert.equal(db.write(store).sync, 42);
    assert.equal(db.read(41).ref.sync, 41);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a saved graph without recorded history is not current even when its writer build agrees', () => {
  const running = buildInfo();
  const graph = { farsight: running, generatedAt: '2026-01-01T00:00:00Z' };
  const missing = currencyAdvice({ role: 'cli', running, graph });
  assert.equal(missing.ok, false);
  assert.match(missing.findings.join('\n'), /history.*not recorded/i);
  assert.equal(currencyAdvice({ role: 'cli', running, graph: { ...graph, sync: 1 } }).ok, true);
});

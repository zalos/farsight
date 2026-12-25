import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { GraphStore, SnapshotDb } from '../../core/dist/index.js';
import { compareFixture, gates } from '../../core/test/fixtures/storyline-compare.ts';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
for (const equals of [false, true])
  test(`storyline JSON retains optional context and gate correspondence (${equals ? 'equals' : 'spaced'} flags)`, () => {
    const cwd = mkdtempSync(join(tmpdir(), 'farsight-storyline-cli-'));
    const dbPath = join(cwd, 'history.db');
    const db = new SnapshotDb(dbPath);
    try {
      for (const sync of [1, 2]) {
        const side = gates(
          gates(compareFixture(sync === 1 ? 'uncut' : 'cap', sync), ['checks/publish.ts']),
          [sync === 1 ? 'old/check.ts' : 'new/check.ts'],
          'saveDraft',
        );
        const store = new GraphStore();
        const nodes = [...side.index.byId.values()];
        if (sync === 2)
          nodes.push({
            ...structuredClone(side.index.byId.get('app::route::publishDraft')!),
            id: 'app::other::publishDraft',
            contract: { status: 'code-only', spec: { path: 'other.yaml', operationId: 'publishDraft' } },
          });
        store.addFragment({
          repo: 'app',
          nodes,
          edges: [...side.index.out.values()].flat(),
        });
        store.meta.journeys = side.meta.journeys;
        db.write(store, { commit: String(sync).repeat(40) });
      }
      db.close();
      const flags = equals
        ? ['--storyline=drafts', '--from=2999-01-01', '--to=2', `--db=${dbPath}`]
        : ['--storyline', 'drafts', '--from', '2999-01-01', '--to', '2', '--db', dbPath];
      // A missing UTC day selects the earlier snapshot; no graph file is needed.
      const raw = new DatabaseSync(dbPath);
      raw.prepare('UPDATE snapshot SET at = ? WHERE sync = 1').run('2025-01-01T12:00:00.000Z');
      raw.prepare('UPDATE snapshot SET at = ? WHERE sync = 2').run('2025-01-03T12:00:00.000Z');
      raw.close();
      const args = flags.map((s) => s.replace('2999-01-01', '2025-01-02'));
      const r = spawnSync(process.execPath, [cli, 'diff', ...args, '--json'], { cwd, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr + r.stdout);
      const doc = JSON.parse(r.stdout);
      assert.equal(doc.schema, 'farsight-diff v1');
      assert.equal(typeof doc.base, 'string'); // Frozen labels stay strings; context belongs to storyline.from/to.
      assert.equal(doc.storyline?.from.fallback.sync, 1);
      assert.equal(doc.storyline?.to.walk.cut, true);
      assert.ok(doc.changes.some((c: any) => c.delta?.correspondence));
      assert.ok(doc.changes.some((c: any) => c.delta?.notCompared));
      assert.ok(!doc.changes.some((c: any) => c.delta?.kind === 'contract'));
    } finally {
      try {
        db.close();
      } catch {}
      rmSync(cwd, { recursive: true, force: true });
    }
  });

test('storyline CLI help names commit references', () => {
  const r = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.match(
    r.stdout.split('\n').find((l) => l.includes('diff --storyline'))!,
    /commit:<sha>/,
  );
});

// The release readiness brief, served and printed (round 2026-10-10, proposal 6): core `readiness()` with
// its commits read from the workspace's commit spine (.farsight/farsight.db). One helper, so
// `GET /api/readiness` and `farsight readiness` cannot disagree.
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { SnapshotDb, readiness, type GraphIndex, type JourneyTree, type Readiness } from '@farsight/core';

/** The brief, with commits since each row's last green run from the spine when the workspace has one. */
export function readinessOf(
  index: GraphIndex,
  tree: JourneyTree,
  storyline: string,
  ws: string,
  repo?: string,
): { brief: Readiness | undefined; spine: 'read' | 'none' } {
  const path = join(ws, '.farsight', 'farsight.db');
  let db: SnapshotDb | undefined;
  try {
    if (existsSync(path)) db = new SnapshotDb(path);
  } catch {
    db = undefined;
  }
  try {
    const brief = readiness(index, tree, storyline, {
      ...(repo ? { repo } : {}),
      ...(db
        ? {
            commitsSince: (r, parts, _since, identity) => {
              if (!identity?.commit || !identity.head) return null;
              const commits = new Map(db!.commitsSince(r, '').map((c) => [c.sha, c]));
              if (!commits.has(identity.commit) || !commits.has(identity.head)) return null;
              // Stop at the run and its known ancestors. Missing history before the run is irrelevant;
              // a missing parent between the run and current code makes this count unknown.
              const before = new Set<string>();
              const earlier = [identity.commit];
              while (earlier.length) {
                const sha = earlier.pop()!;
                if (before.has(sha)) continue;
                before.add(sha);
                earlier.push(...(commits.get(sha)?.parents ?? []));
              }
              const after = new Set<string>();
              const pending = [identity.head];
              let reachedRun = false;
              while (pending.length) {
                const sha = pending.pop()!;
                if (sha === identity.commit) reachedRun = true;
                if (before.has(sha) || after.has(sha)) continue;
                const c = commits.get(sha);
                if (!c) return null;
                after.add(sha);
                pending.push(...c.parents);
              }
              if (!reachedRun) return null;
              return db!.commitsTouching(r, parts).filter((c) => after.has(c.sha)).length;
            },
          }
        : {}),
    });
    return { brief, spine: db ? 'read' : 'none' };
  } finally {
    db?.close();
  }
}

// The release readiness brief, served and printed (round 2026-10-10, proposal 6): core `readiness()` with
// its commits read from the workspace's commit spine (.farsight/farsight.db). One helper, so
// `GET /api/readiness` and `farsight readiness` cannot disagree.
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  SnapshotDb,
  readiness,
  type GraphIndex,
  type JourneyTree,
  type Readiness,
  type CommitRow,
} from '@farsight/core';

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
    const histories = new Map<string, Map<string, CommitRow>>();
    const ranges = new Map<string, Set<string> | null>();
    const range = (repo: string, from: string, head: string): Set<string> | null => {
      const key = JSON.stringify([repo, from, head]);
      if (ranges.has(key)) return ranges.get(key)!;
      const keep = (result: Set<string> | null) => {
        ranges.set(key, result);
        return result;
      };
      let commits = histories.get(repo);
      if (!commits) {
        commits = new Map(db!.commitsSince(repo, '').map((c) => [c.sha, c]));
        histories.set(repo, commits);
      }
      if (!commits.has(from) || !commits.has(head)) return keep(null);
      const before = new Set<string>();
      const earlier = [from];
      while (earlier.length) {
        const sha = earlier.pop()!;
        if (before.has(sha)) continue;
        before.add(sha);
        earlier.push(...(commits.get(sha)?.parents ?? []));
      }
      const after = new Set<string>();
      const pending = [head];
      let reachedRun = false;
      while (pending.length) {
        const sha = pending.pop()!;
        if (sha === from) reachedRun = true;
        if (before.has(sha) || after.has(sha)) continue;
        const c = commits.get(sha);
        if (!c) return keep(null);
        after.add(sha);
        pending.push(...c.parents);
      }
      return keep(reachedRun ? after : null);
    };
    const brief = readiness(index, tree, storyline, {
      ...(repo ? { repo } : {}),
      ...(db
        ? {
            commitsSince: (r, parts, _since, identity) => {
              if (!identity?.commit || !identity.head) return null;
              const after = range(r, identity.commit, identity.head);
              if (!after) return null;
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

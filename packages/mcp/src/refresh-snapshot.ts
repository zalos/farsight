import { dirname, join } from 'node:path';
import { SnapshotDb, buildInfo, t, type GraphStore, type SourceStat } from '@farsight/core';
import { gitHead } from '@farsight/parsers';

/** Record fresh facts before saving, using the graph's workspace rather than the MCP process's cwd. */
export function recordRefreshSnapshot(store: GraphStore, graphPath: string, sources: SourceStat[]): string {
  const workspace = dirname(graphPath);
  const commit = gitHead(workspace) ?? (sources.length === 1 ? sources[0]?.commit : undefined);
  // save() stamps this too. Set it before write() so history carries the same writer build.
  store.meta.farsight = buildInfo();
  if (commit) store.meta.commit = commit;
  let db: SnapshotDb | undefined;
  try {
    db = new SnapshotDb(join(workspace, '.farsight', 'farsight.db'));
    const ref = db.write(store, { commit, sources });
    return t('mcp.refresh.recorded', 'professional')
      .replace('{sync}', String(ref.sync))
      .replace('{digest}', ref.digest)
      .replace(
        '{commit}',
        ref.commit
          ? t('mcp.refresh.commit', 'professional').replace('{commit}', ref.commit)
          : t('mcp.refresh.noCommit', 'professional'),
      );
  } catch {
    // History may be unavailable or unwritable. Fresh facts must not borrow an old snapshot identity.
    return t('mcp.refresh.noHistory', 'professional');
  } finally {
    db?.close();
  }
}

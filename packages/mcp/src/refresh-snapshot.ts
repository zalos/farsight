import { dirname, join } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { SnapshotDb, GraphStore, t, type GraphMeta, type SourceStat } from '@farsight/core';
import { gitHead } from '@farsight/parsers';

/** Record fresh facts before saving, using the graph's workspace rather than the MCP process's cwd. */
export function recordRefreshSnapshot(
  store: GraphStore,
  graphPath: string,
  sources: SourceStat[],
  previous: GraphMeta = {},
): string {
  const workspace = dirname(graphPath);
  const commit = gitHead(workspace) ?? (sources.length === 1 ? sources[0]?.commit : undefined);
  if (commit) store.meta.commit = commit;
  let db: SnapshotDb | undefined;
  try {
    db = new SnapshotDb(join(workspace, '.farsight', 'farsight.db'));
    const latest = db.list(1)[0]?.sync ?? 0;
    const ref = db.write(store, { commit, sources, afterSync: previous.sync });
    const recorded = t('mcp.refresh.recorded', 'professional')
      .replace('{sync}', String(ref.sync))
      .replace('{digest}', ref.digest)
      .replace(
        '{commit}',
        ref.commit
          ? t('mcp.refresh.commit', 'professional').replace('{commit}', ref.commit)
          : t('mcp.refresh.noCommit', 'professional'),
      );
    return latest < (previous.sync ?? 0)
      ? [
          t('mcp.refresh.historyBehind', 'professional')
            .replace('{previous}', String(previous.sync))
            .replace('{next}', String(ref.sync)),
          recorded,
        ].join('\n')
      : recorded;
  } catch (error) {
    // History may be unavailable or unwritable. Fresh facts must not borrow an old snapshot identity.
    const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0]!;
    store.meta.refresh = {
      state: 'unrecorded',
      at: new Date().toISOString(),
      reasons: [reason],
      ...(previous.sync != null ? { previousSync: previous.sync } : {}),
    };
    return t('mcp.refresh.noHistory', 'professional').replace('{error}', () => reason);
  } finally {
    db?.close();
  }
}

/** Refuse a partial source loop before it can turn unread sources into removals. No source auth is copied. */
export function incompleteRefreshReasons(store: GraphStore, graphPath: string): string[] {
  const reasons: string[] = [];
  const known = new Set<string>();
  const path = join(dirname(graphPath), '.farsight', 'settings.json');
  if (existsSync(path)) {
    try {
      const settings = JSON.parse(readFileSync(path, 'utf8')) as {
        sources?: { id?: string; name?: string; type?: string; enabled?: boolean }[];
      };
      if (settings.sources !== undefined && !Array.isArray(settings.sources)) throw new Error();
      const enabledCode = new Set<string>();
      for (const source of settings.sources ?? []) {
        const name = source.name ?? source.id ?? '';
        known.add(name);
        if (source.enabled === false) continue;
        if (source.type === 'local' || source.type === 'git') enabledCode.add(name);
        if (source.type !== 'local' && source.type !== 'git') {
          reasons.push(
            t('mcp.refresh.nonCode', 'professional')
              .replace('{kind}', source.type ?? '')
              .replace('{name}', () => name),
          );
        } else if (!Object.hasOwn(store.roots, name)) {
          reasons.push(t('mcp.refresh.noRoot', 'professional').replace('{name}', () => name));
        }
      }
      if (settings.sources)
        for (const name of Object.keys(store.roots)) {
          if (!enabledCode.has(name))
            reasons.push(t('mcp.refresh.changedSource', 'professional').replace('{name}', () => name));
        }
    } catch {
      reasons.push(t('mcp.refresh.settings', 'professional'));
    }
  }
  for (const [name, root] of Object.entries(store.roots)) {
    if (!existsSync(root)) reasons.push(t('mcp.refresh.missing', 'professional').replace('{name}', () => name));
  }
  for (const name of Object.keys(store.meta.repos ?? {})) {
    if (!Object.hasOwn(store.roots, name) && !known.has(name))
      reasons.push(t('mcp.refresh.noRoot', 'professional').replace('{name}', () => name));
  }
  return [...new Set(reasons)];
}

/** A metadata-only attempt marker keeps earlier facts, source stamps, writer and generation time intact. */
export function preserveIncompleteRefresh(store: GraphStore, graphPath: string, reasons: string[]): GraphStore {
  const doc = store.toJSON();
  const kept = new GraphStore();
  kept.addFragment({ repo: '', nodes: doc.nodes, edges: doc.edges });
  for (const [repo, meta] of Object.entries(doc.meta.repos ?? {}))
    kept.addFragment({ repo, nodes: [], edges: [], meta });
  kept.roots = { ...store.roots };
  kept.meta = { ...doc.meta, refresh: { state: 'partial', at: new Date().toISOString(), reasons } };
  writeFileSync(graphPath, JSON.stringify(kept.toJSON(), null, 1));
  return kept;
}

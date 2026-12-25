import type { StringEntry } from './strings.js';

const same = (words: string, define: string): StringEntry => ({ hud: words, professional: words, define });

export const MCP_REFRESH_STRINGS: Record<string, StringEntry> = {
  'mcp.refresh.recorded': same(
    'snapshot recorded: sync:{sync} · digest {digest} · {commit}',
    'The refreshed graph was recorded as a new snapshot in the history beside its graph file. Its sync, content digest, timezone and available source commit are carried by the saved graph and the graph this MCP process serves.',
  ),
  'mcp.refresh.commit': same('commit {commit}', 'The workspace commit, or the source commit when the workspace contains one source and is not itself a Git checkout. Each source’s own commit is also recorded in the snapshot history.'),
  'mcp.refresh.noCommit': same('commit not recorded', 'No workspace commit could be read, and there was no single source with a readable commit. The new snapshot does not inherit a commit from an earlier graph.'),
  'mcp.refresh.noHistory': same(
    '⚠ snapshot not recorded: history could not be written: {error}. This refreshed graph has no recorded sync or snapshot digest.',
    'Re-ingest succeeded but the history beside the graph file could not be written. The new facts are saved without an old sync or snapshot digest; a source commit is retained only when it was read from the current checkout.',
  ),
  'mcp.refresh.partial': same('Refresh was not completed: {reasons}. The graph and its earlier snapshot identity were kept; run a full workspace sync.', 'The recorded roots alone cannot read the whole configured workspace. Refresh kept the previous graph and snapshot identity instead of saving a partial graph or recording false removals. A complete workspace sync is required.'),
  'mcp.refresh.unrecorded': same('History was not recorded for this refreshed graph: {reasons}. Run a full workspace sync to record it.', 'The refreshed facts were saved without a snapshot identity because history could not be written. Status remains out of date until a complete sync records the graph.'),
  'mcp.refresh.nonCode': same('configured {kind} source {name} needs a full workspace sync', 'A standalone API contract, design or work source is read by workspace sync, not by a code-root refresh.'),
  'mcp.refresh.missing': same('checkout for {name} was not reached', 'The recorded checkout is unavailable. Its earlier facts are kept instead of recording their removal.'),
  'mcp.refresh.noRoot': same('source {name} has no recorded checkout root', 'This configured or recorded source cannot be re-ingested from the graph’s code roots. A full workspace sync reads it.'),
  'mcp.refresh.settings': same('workspace settings were not read', 'Refresh could not read the workspace source declarations, so it cannot claim a complete workspace read. The settings contents are never repeated in this warning.'),
  'mcp.refresh.historyBehind': same('⚠ history does not contain loaded sync:{previous}; refresh recorded sync:{next} without reusing an earlier number.', 'The history beside this graph is missing the graph’s previous snapshot. The refreshed graph uses a later identifier and does not pretend that an earlier snapshot was recovered.'),
  'mcp.refresh.description': same('Re-ingests a complete code-only workspace from its recorded roots, records a new history snapshot, saves the graph and reloads it. Use after source code changes. When a checkout is missing or a configured API contract, design or work source requires the full workspace reader, keeps the previous graph and snapshot identity, names what could not be read and marks status as requiring a full workspace sync. reload:true, when available, only reads the saved graph; it does not write history.', 'Only a complete workspace read receives a new sync number. A code-root refresh cannot replace a workspace sync when other source kinds are enabled. Failed history writes retain usable new facts with an explicit unrecorded-history status.'),
  'mcp.refresh.pinned': same('This session is pinned to a snapshot; refresh_graph is unavailable. Open a current-graph session to refresh.', 'A recorded snapshot is read-only; refresh never changes its graph file or history.'),
  'mcp.refresh.noSnapshot': same('History was not recorded for this saved graph. Run a full workspace sync to record it.', 'A saved graph without a snapshot identifier is usable but does not have recorded history. Matching build stamps alone cannot make its history current.'),
  'mcp.refresh.changedSource': same('recorded source {name} is no longer an enabled code source in workspace settings', 'A full workspace sync applies source removal or reorganisation. Refresh does not record facts from a checkout the workspace no longer enables.'),
};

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
    '⚠ snapshot not recorded: history could not be written. This refreshed graph has no recorded sync or snapshot digest.',
    'Re-ingest succeeded but the history beside the graph file could not be written. The new facts are saved without an old sync or snapshot digest; a source commit is retained only when it was read from the current checkout.',
  ),
};

import type { StringEntry } from './strings.js';

const same = (words: string, define: string): StringEntry => ({ hud: words, professional: words, define });

export const MCP_CURRENCY_STRINGS: Record<string, StringEntry> = {
  'mcp.currency.reloaded': same(
    'reloaded graph: {from} → {to}; answering from the graph now on disk.',
    'Before answering a tool call, Farsight found a changed graph file and loaded it. The identifiers name the previously loaded graph and the replacement. This reload reads the saved graph; it does not re-ingest the source.',
  ),
  'mcp.currency.stale': same(
    '⚠ stale graph: loaded {loaded}; the disk graph is newer or unreadable and could not be loaded. Answering from the loaded graph; the next call retries.',
    'The saved graph changed or could not be read. Farsight kept the previously loaded graph so the call can still be answered, and retries loading the file on the next tool call. This answer may omit newer facts.',
  ),
  'mcp.currency.loaded': same(
    'loaded graph: {loaded} · writer build {build}',
    'The identity of the graph this MCP process is answering from, and the Farsight build that wrote that graph. This is separate from the build running the process.',
  ),
  'mcp.currency.sync': same('sync:{sync}', 'The recorded snapshot identifier of the loaded graph.'),
  'mcp.currency.unrecorded': same('sync not recorded · generated {at}', 'This graph has no recorded snapshot identifier; its generation time is shown when available.'),
  'mcp.currency.unavailable': same('not recorded', 'The saved graph does not record this identity or build fact.'),
  'mcp.currency.build': same('{version} · built {at}{commit}', 'The version, build time and optional commit of the Farsight build that wrote the loaded graph.'),
  'mcp.currency.commit': same(' · commit {commit}', 'The source commit of the Farsight build that wrote the loaded graph.'),
  'mcp.currency.refreshDescription': same('Re-ingests a complete code-only workspace from its recorded roots, records a new history snapshot, saves the graph and reloads it. Use after source code changes. When a checkout is missing or a configured API contract, design or work source requires the full workspace reader, keeps the previous graph and snapshot identity, names what could not be read and marks status as requiring a full workspace sync. reload:true only reads the saved graph; it does not write history.', 'Only a complete workspace read receives a new sync number. A code-root refresh cannot replace a workspace sync when other source kinds are enabled. Failed history writes retain usable new facts with an explicit unrecorded-history status.'),
  'mcp.currency.reloadOption': same('read the saved graph again without re-ingesting sources', 'Reload the graph file this MCP process serves, even if its file identity has not changed.'),
  'mcp.currency.pinned': same('This session is pinned to a snapshot; refresh_graph is unavailable. Open a current-graph session to refresh.', 'A session opened with --as-of reads one recorded snapshot. It never follows graph-file changes and cannot re-ingest or reload the snapshot file.'),
  'mcp.currency.written': same('{identity} written {at}', 'When two separately written graphs have the same snapshot number, their recorded write times distinguish them.'),
  'mcp.currency.writer': same('{identity} writer build {build}', 'When two graphs have the same snapshot number and write time, their recorded writer builds distinguish them when those builds differ.'),
  'mcp.currency.sameIdentity': same('reloaded graph file: {identity}; its recorded snapshot number and write time are unchanged.', 'The saved file changed, so it was reloaded, but its printed snapshot number, write time and writer build do not distinguish the two files. This does not claim that the source or the recorded snapshot changed.'),
};

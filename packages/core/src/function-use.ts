import type { GraphIndex } from './query.js';
import type { GraphNode } from './graph.js';
import { t, type Register } from './strings.js';

/** Incoming execution and function-value references, deliberately kept apart. */
export function functionUse(index: GraphIndex, id: string): { calledBy: GraphNode[]; referencedBy: GraphNode[] } {
  const incoming = index.in.get(id) ?? [];
  const nodes = (kind: 'calls' | 'references') =>
    [...new Set(incoming.filter((e) => e.kind === kind).map((e) => e.from))].flatMap((from) => {
      const node = index.byId.get(from);
      return node ? [node] : [];
    });
  return { calledBy: nodes('calls'), referencedBy: nodes('references') };
}

export function functionUseLine(
  index: GraphIndex,
  id: string,
  register: Register = 'professional',
): string | undefined {
  if (!index.byId.has(id)) return undefined;
  const use = functionUse(index, id);
  const hasEntry = (index.in.get(id) ?? []).some((edge) =>
    ['calls', 'renders', 'http', 'consumes'].includes(edge.kind),
  );
  return t(
    use.calledBy.length
      ? 'functionUse.called'
      : hasEntry
        ? 'functionUse.entered'
        : use.referencedBy.length
          ? 'functionUse.referenced'
          : 'functionUse.none',
    register,
  );
}

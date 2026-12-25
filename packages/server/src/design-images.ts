import { statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { figmaFileKey, type AbsenceWord, type GraphNode, type GraphIndex, type JourneySummary } from '@farsight/core';

/** A fresh cached render is usable without making a provider request or exposing its credential. */
export function freshFigmaRender(ws: string, node: GraphNode): string | null {
  const key = figmaFileKey(node.design?.url);
  const id = node.design?.nodeId;
  if (!key || !id) return null;
  const dir = resolve(ws, '.farsight', 'cache', 'design', key);
  const path = resolve(dir, `${id}.png`);
  if (!path.startsWith(dir + sep)) return null;
  try {
    const stat = statSync(path);
    const fresh = node.design?.lastModified
      ? stat.mtimeMs >= Date.parse(node.design.lastModified)
      : Date.now() - stat.mtimeMs < 864e5;
    return stat.isFile() && fresh ? path : null;
  } catch {
    return null;
  }
}

type Availability = { hasImage: boolean; imageAbsent?: AbsenceWord };

/** Local facts only. Configured, uncached Figma frames still need their image request to discover remote bytes. */
function availability(node: GraphNode, roots: Record<string, string>, ws: string): Availability {
  const image = node.design?.image;
  let hasImage = false;
  if (image?.kind === 'file') {
    const root = roots[node.loc?.repo ?? node.id.split('::')[0]!];
    if (root && image.path) {
      const path = resolve(root, image.path);
      if (path === resolve(root) || path.startsWith(resolve(root) + sep)) {
        try {
          hasImage = statSync(path).isFile();
        } catch {
          /* not indexed here */
        }
      }
    }
  } else if (image?.kind === 'figma') {
    hasImage =
      !!freshFigmaRender(ws, node) ||
      !!(process.env.FIGMA_TOKEN && figmaFileKey(node.design?.url) && node.design?.nodeId);
  }
  return { hasImage, imageAbsent: hasImage ? undefined : 'notIndexed' };
}

/** A response-local view. Neither graph nodes nor cached core summaries are changed. */
export function imageView(index: GraphIndex, roots: Record<string, string>, ws: string) {
  const states = new Map<string, Availability>();
  return <T extends { id?: string; nodeId?: string }>(row: T): T & Partial<Availability> => {
    const node = index.byId.get(row.nodeId ?? row.id ?? '');
    if (!node?.design || node.kind === 'flow' || node.kind === 'design') return row;
    let state = states.get(node.id);
    if (!state) {
      state = availability(node, roots, ws);
      states.set(node.id, state);
    }
    return { ...row, ...state };
  };
}

export function imageSummary(summary: JourneySummary, view: ReturnType<typeof imageView>): JourneySummary {
  return {
    ...summary,
    user: summary.user.map(view),
    segments: summary.segments.map((segment) =>
      segment.screen ? { ...segment, screen: view(segment.screen) } : segment,
    ),
  };
}

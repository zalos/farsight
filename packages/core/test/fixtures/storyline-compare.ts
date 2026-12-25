import { buildIndex, GraphStore, type CompareSide } from '../../dist/index.js';
import { cutFixture } from './journey-cut.ts';

export function compareFixture(kind: 'cap' | 'uncut', sync: number): CompareSide {
  const f = cutFixture(kind);
  // This fixture tests an actual visit cut, rather than a declared path the fair planner can recover.
  // Dedicated fair-walk fixtures cover declared-action selection and threshold crossings.
  if (kind === 'cap') for (const node of f.nodes) if (node.design) node.design.operations = [];
  f.nodes.push({ id: 'app::design::drafts', kind: 'design', name: 'Drafts', tags: [] });
  for (const n of f.nodes.filter((n) => n.design))
    f.edges.push({ id: `contains:${n.id}`, kind: 'contains', from: 'app::design::drafts', to: n.id });
  const meta = new GraphStore().meta;
  meta.journeys = {
    app: {
      personas: [],
      groups: [],
      flows: {},
      notes: [],
      storylines: [
        { id: 'drafts', name: 'Draft lifecycle', journeys: ['Manage drafts'], from: 'docs/design/screens.json' },
      ],
    },
  };
  return { index: buildIndex(f.nodes, f.edges), meta, end: { sync } };
}

export function gates(side: CompareSide, paths: string[], target = 'publishDraft') {
  const nodes = [...side.index.byId.values()];
  const edges = [...side.index.out.values()].flat();
  for (const path of paths) {
    const id = `app::${path}::requireApproval`;
    nodes.push({
      id,
      kind: 'guard',
      name: 'requireApproval: Draft is ready',
      tags: [],
      facets: { business: { label: 'Draft is ready' } },
      loc: { repo: 'app', path, line: 1 },
    });
    edges.push({ id: `guard:${id}`, kind: 'guards', from: id, to: `app::route::${target}` });
  }
  return { ...side, index: buildIndex(nodes, edges) };
}


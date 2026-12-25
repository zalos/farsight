import type { GraphNode, GraphEdge } from '../../dist/index.js';

/** Invented application words for the ask and MCP resolution regressions. */
export function askResolutionFixture() {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string, extra: Partial<GraphNode> = {}) => {
    const id = `app::${kind}::${name}`;
    nodes.push({ id, kind, name, tags: [], ...extra });
    return id;
  };
  const link = (kind: GraphEdge['kind'], from: string, to: string) => {
    edges.push({ id: `${kind}|${from}|${to}`, kind, from, to });
  };
  const flow = add('flow', 'Manage orders');
  const screen = add('page', 'Order desk');
  const send = add('route', 'POST /orders/:id/send');
  const back = add('route', 'POST /orders/:id/send-back');
  const client = add('function', 'onSend', { facets: { business: { label: 'Send order' } } });
  const guard = add('guard', 'requireRole(orders:reviewer)');
  const external = add('external', 'Parcel Relay');
  const unused = add('external', 'Archive Relay');
  const table = add('table', 'orders', {
    lifecycle: { field: 'status', statuses: ['open', 'refused'], transitions: [], provenance: [] },
  });
  link('renders', flow, screen);
  link('calls', screen, client);
  link('http', client, send);
  link('calls', send, external);
  edges.push({ id: 'reviewer-role', kind: 'guards', from: guard, to: back, meta: { requires: 'orders:reviewer' } });
  return { nodes, edges, flow, screen, send, back, external, unused, table };
}

export function configureResolutionFixture() {
  const nodes: GraphNode[] = [
    { id: 'app::page::Required fields overview', kind: 'page', name: 'Required fields overview', tags: [] },
    { id: 'app::page::Required fields settings', kind: 'page', name: 'Required fields settings', tags: [] },
    {
      id: 'app::function::requiredFields.add', kind: 'function', name: 'requiredFields.add', tags: [],
      loc: { repo: 'app', path: 'src/settings/strings.ts', line: 1 },
    },
    {
      id: 'app::table::preferences', kind: 'table', name: 'preferences', tags: [],
      signature: 'columns: id, required_fields, required_field_labels, extra_fields',
    },
    {
      id: 'app::page::Setup', kind: 'page', name: 'Setup', tags: [],
      design: { origin: 'manifest', status: 'both', name: 'Order setup' },
      facets: { business: { description: 'Choose the required fields for every order.' } },
    },
  ];
  return { nodes, edges: [] as GraphEdge[], settings: 'app::page::Setup' };
}

export const ASK_FIXTURE_QUESTIONS = [
  'Who may send an order back?',
  'Who may send an order?',
  'What guards send?',
  'What does a customer see when an order is refused?',
  'Which steps reach Parcel Relay?',
  'Which steps talk to Parcel Relay?',
  'Which steps reach Archive Relay?',
  'Can the required fields be configured?',
] as const;

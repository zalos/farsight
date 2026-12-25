import type { GraphNode, GraphEdge } from '../../dist/index.js';

/** Invented workflow with a planned rival and two distinct approval actions. */
export function approvalReviewFixture() {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string, extra: Partial<GraphNode> = {}) => {
    const id = `app::${kind}::${name}`;
    nodes.push({ id, kind, name, tags: [], ...extra });
    return id;
  };
  const link = (kind: GraphEdge['kind'], from: string, to: string, meta?: GraphEdge['meta']) =>
    edges.push({ id: `${kind}|${from}|${to}`, kind, from, to, ...(meta ? { meta } : {}) });
  const flow = add('flow', 'Review requests');
  const screen = add('page', 'Review desk');
  const planned = add('component', 'Approve an invoice pending customer approval', {
    design: { origin: 'manifest', status: 'design-only' },
    facets: { business: { label: 'Approve an invoice pending customer approval' } },
  });
  link('renders', flow, screen);
  link('calls', screen, planned);
  const plannedOperation = add('route', 'POST /invoices/:id/approve', {
    contract: { status: 'declared', apiId: 'api', summary: 'Approve an invoice pending customer approval' },
  });
  link('http', planned, plannedOperation);
  const invoice = add('route', 'POST /api/v1/ops/invoices/:id/approve', {
    loc: { repo: 'app', path: 'server/invoices.ts', line: 10 },
  });
  const vendor = add('route', 'POST /api/v1/ops/vendor-accounts/:id/approve', {
    facets: { business: { label: 'Approve a new vendor account and send its vendor card to Parcel Relay',
      description: 'The invoice approval and invoice sending workflow can reach Parcel Relay.' } },
    loc: { repo: 'app', path: 'server/vendors.ts', line: 20 },
  });
  const guard = add('guard', 'requireRole(reviewers)');
  link('guards', guard, invoice, { requires: 'reviewer' });
  link('guards', guard, vendor, { requires: 'vendor-admin' });
  link('calls', screen, vendor);
  const description = add('route', 'POST /api/v1/ops/shipments/:id/approve', {
    docs: 'Approve an invoice and send the invoice to Parcel Relay.',
    facets: { business: { label: 'Approve a shipment', description: 'Approve an invoice and send the invoice to Parcel Relay.' } },
  });
  return { nodes, edges, add, link, flow, screen, planned, plannedOperation, invoice, vendor, guard, description };
}

export function externalReviewFixture() {
  const nodes: GraphNode[] = [
    { id: 'flow', kind: 'flow', name: 'Deliver requests', tags: [] },
    { id: 'shared', kind: 'function', name: 'deliver', tags: [] },
    { id: 'relay', kind: 'external', name: 'Parcel Relay', tags: [] },
  ];
  const edges: GraphEdge[] = [{ id: 'relay-call', kind: 'http', from: 'shared', to: 'relay' }];
  for (let n = 0; n < 3; n++) {
    nodes.push({ id: `screen${n}`, kind: 'page', name: `Desk ${n}`, tags: [] });
    nodes.push({ id: `route${n}`, kind: 'route', name: `POST /requests/:id/deliver${n}`, tags: [] });
    edges.push({ id: `screen${n}`, kind: 'renders', from: 'flow', to: `screen${n}`, meta: { line: n } });
    edges.push({ id: `action${n}`, kind: 'http', from: `screen${n}`, to: `route${n}` });
    edges.push({ id: `shared${n}`, kind: 'calls', from: `route${n}`, to: 'shared' });
  }
  return { nodes, edges };
}

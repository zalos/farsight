import { buildIndex, journey, type GraphNode, type GraphEdge } from '../../dist/index.js';

export function recordFixture(options: { signIn?: boolean; generic?: boolean; guardOnly?: boolean; off?: boolean } = {}) {
  const node = (kind: GraphNode['kind'], name: string): GraphNode => ({ id: `orders::${kind}::${name}`, kind, name, tags: [] });
  const flow = node('flow', options.signIn ? 'Sign in' : options.generic ? 'Review work' : 'Approve orders');
  const screen = node('page', 'Desk'), route = node('route', options.signIn ? 'POST /sign-in' : 'POST /orders/:id/approve');
  const handler = node('function', 'handle'), writer = node(options.guardOnly ? 'guard' : 'function', 'approveOrder');
  const enqueue = node('function', 'enqueue'), orders = node('table', 'orders'), outbox = node('table', 'outbox');
  orders.lifecycle = { field: 'status', statuses: ['PENDING','APPROVED'], transitions: [{from:'PENDING',to:'APPROVED',by:writer.id}], provenance: [] };
  outbox.lifecycle = { field: 'status', statuses: ['WAITING','IN_FLIGHT','WRITTEN'], transitions: ['WAITING','IN_FLIGHT','WRITTEN'].map(to=>({to,by:enqueue.id})), provenance: [] };
  screen.design = { id: 'desk', status: 'both', operations: [options.signIn ? 'signIn' : 'approveOrder'] };
  route.contract = { status: 'both', spec: { path: 'orders.yaml', operationId: options.signIn ? 'signIn' : 'approveOrder' } };
  const auxiliary = node('route', 'POST /outbox/:id/retry');
  auxiliary.contract = { status: 'both', spec: { path: 'orders.yaml', operationId: 'retryOutbox' } };
  const edges: GraphEdge[] = [];
  const link = (kind: GraphEdge['kind'], from: GraphNode, to: GraphNode, meta = {}) => edges.push({id:`${edges.length}`,kind,from:from.id,to:to.id,meta});
  link('renders',flow,screen); link('http',screen,route,{line:30}); link('calls',route,handler);
  link('http',screen,auxiliary,{line:40}); link('calls',auxiliary,enqueue); link('writes',enqueue,outbox);
  if(!options.signIn) { link('calls',handler,writer,options.off ? {inactive:true,whenFlag:'APPROVE',whenValue:false,whenAt:'flags.ts:1'} : options.guardOnly ? {via:'guard'} : {}); link('writes',writer,orders); }
  const nodes=[flow,screen,route,handler,writer,enqueue,orders,outbox,auxiliary],index=buildIndex(nodes,edges),walk=journey(index,flow.id);
  return {nodes,edges,index,walk,flow,screen,route,handler,enqueue,auxiliary,orders,outbox,writer};
}


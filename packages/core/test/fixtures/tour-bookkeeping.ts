import {buildIndex,tourOf,tourLines,type GraphNode,type GraphEdge} from '../../dist/index.js';
import {gateListFixture} from './gate-list.ts';

export function bookkeepingFixture({ direct = false, marked = false, readOnly = false,secondScreen=false,domainWrite=false } = {}) {
  const f = gateListFixture(0, false);
  f.nodes.find((n) => n.kind === 'table')!.lifecycle = undefined;
  f.edges = f.edges.filter((e) => e.kind !== 'writes');
  const records: GraphNode[] = ['sessions', 'audit_entries'].map((name) => ({
    id: `app::table::${name}`,
    name,
    kind: 'table',
    tags: marked ? ['bookkeeping'] : [],
  }));
  const guard: GraphNode = { id: 'app::auth.ts::requireSession', name: 'requireSession', kind: 'guard', tags: [] };
  const edges: GraphEdge[] = [
    { id: 'guard-call', kind: 'calls', from: f.handler, to: guard.id, meta: { via: 'guard' } },
  ];
  for (const n of records)
    edges.push({ id: n.id, kind: readOnly ? 'reads' : 'writes', from: marked ? f.handler : guard.id, to: n.id });
  const orders = f.nodes.find((n) => n.kind === 'table')!;
  edges.push({ id: 'domain-read', kind: 'reads', from: f.handler, to: orders.id });
  if (direct) edges.push({ id: 'domain-write', kind: 'writes', from: f.handler, to: records[0]!.id });
  f.nodes.push(...records, guard);
  f.edges.push(...edges);
  if(domainWrite)f.edges.push({id:'domain-write-extra',kind:'writes',from:f.handler,to:orders.id});
  if(secondScreen){
    const page:GraphNode={id:'app::page::Later desk',kind:'page',name:'Later desk',tags:[],design:{id:'later',status:'both'}};
    const client=f.edges.find(e=>e.from===f.screen&&e.kind==='calls')!.to;
    f.nodes.push(page);f.edges.push({id:'later-render',kind:'renders',from:f.flow,to:page.id,meta:{line:20}},{id:'later-client',kind:'calls',from:page.id,to:client});
  }
  const index = buildIndex(f.nodes, f.edges),
    tour = tourOf(index, f.flow)!;
  return { ...f,tour, text: tourLines(tour).join('\n'), biz: tourLines(tour, { business: true }).join('\n') };
}

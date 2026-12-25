import { applyConfig, buildIndex, type GraphNode } from '../../dist/index.js';
import { gateListFixture } from './gate-list.ts';

export function tourNamesFixture(glossary = true) {
  const f = gateListFixture(0, false);
  const table = f.nodes.find(n=>n.kind==='table')!;
  table.store = { name:'Postgres',kind:'sql',engine:'postgres',via:'config' };
  if(glossary) applyConfig(f.nodes,{glossary:{orders:{label:'Purchase Request'}}},f.edges);
  for(const name of ['Atlas ERP','WorkCloud Connect']) {
    const external: GraphNode = {id:`app::external::${name}`,kind:'external',name,tags:[],external:{kind:'http',source:'config'}};
    f.nodes.push(external);
    f.edges.push({id:`http:${name}`,kind:'http',from:f.handler,to:external.id});
  }
  return {...f,table,index:buildIndex(f.nodes,f.edges)};
}

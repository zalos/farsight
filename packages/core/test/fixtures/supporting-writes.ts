import { buildIndex, flowSummary, tourOf, tourLines, type GraphNode, type GraphEdge } from '../../dist/index.js';

export function supportingWritesFixture(kind: 'action'|'gate'|'repeat'|'history'|'page-group'|'writer-group'|'reads' = 'action', actionName='deactivateUser') {
 const nodes:GraphNode[]=[],edges:GraphEdge[]=[];
 const node=(type:GraphNode['kind'],name:string,extra:Partial<GraphNode>={})=>{const n:GraphNode={id:`app::${type}::${name}`,name,kind:type,tags:[],loc:{repo:'app',path:name+'.ts',line:1},...extra};nodes.push(n);return n;};
 let serial=0;const link=(type:GraphEdge['kind'],a:GraphNode,b:GraphNode,meta:GraphEdge['meta']={})=>{const e:GraphEdge={id:'e'+serial++,from:a.id,to:b.id,kind:type,meta:{line:serial,...meta}};edges.push(e);return e;};
 const flow=node('flow','Manage orders',{design:{id:'flow',status:'both'}}),sessions=node('table','sessions'),orders=node('table','orders');
 const page=(name:string,group?:string)=>{const n=node('page',name,{design:{id:name,status:'both'},...(group?{group}:{})});link('renders',flow,n);return n;};
 const action=(p:GraphNode,name:string,target?:GraphNode)=>{const client=node('function',name+'Client',{facets:{business:{label:name.replace(/([a-z])([A-Z])/g,'$1 $2')}}}),route=node('route','POST /'+name,{contract:{status:'both',summary:name.replace(/([a-z])([A-Z])/g,'$1 $2')}}),handler=target??node('function',name);link('calls',p,client);link('http',client,route);link('calls',route,handler);return handler;};
 if(kind==='page-group')flow.group='Bookkeeping';
 const guard=node('guard','requireSession');const touch=node('function','touchSession');link('calls',guard,touch);link('writes',touch,sessions);
 const gated=(p:GraphNode,name:string)=>{const a=action(p,name);link('calls',a,guard,{via:'guard'});return a;};
 if(kind==='action'||kind==='gate'){
  const p=page('Users');const a=node('guard',actionName,{tags:['action-gate']});link('writes',a,sessions);const h=action(p,'Deactivate',kind==='action'?a:undefined);if(kind==='gate')link('calls',h,a,{via:'guard'});
 }else if(kind==='repeat'){
  const p=page('Orders');gated(p,'First');gated(p,'Second');const h=action(p,'Direct');link('calls',h,touch);
 }else if(kind==='history'){
  const p=page('Sign in');const h=action(p,'signInWithPassword');link('writes',h,sessions);
  gated(page('Order list'),'listOrders');const read=action(page('Session desk'),'viewSessions');link('reads',read,sessions);
 }else if(kind==='reads'){
  const h=action(page('Orders'),'viewOrders');link('reads',h,orders);link('calls',h,guard,{via:'guard'});edges.splice(edges.findIndex(e=>e.from===touch.id&&e.kind==='writes'),1);link('reads',touch,sessions);
 }else{
  const h=action(page('Orders',kind==='page-group'?'Bookkeeping':undefined),'saveOrder');if(kind==='writer-group')h.group='Bookkeeping';link('writes',h,orders);
 }
 const index=buildIndex(nodes,edges),walk=flowSummary(index,flow.id)!,tour=tourOf(index,flow.id)!;
 return {nodes,edges,index,flow:flow.id,sessions:sessions.id,orders:orders.id,j:walk.j,sum:walk.sum,tour,biz:tourLines(tour,{business:true,cites:false}).join('\n'),text:tourLines(tour,{cites:false}).join('\n')};
}

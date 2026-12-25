import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createParser } from '../dist/index.js';
import { tsJsAdapter } from '../dist/tsjs.js';
async function parse(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'role-review-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const grant = (r: Awaited<ReturnType<typeof parse>>, action: string) =>
  r.graph.edges.filter(
    (e) => e.kind === 'guards' && e.to.endsWith(`::${action}`) && typeof e.meta?.requires === 'string',
  );
const roles = (r: Awaited<ReturnType<typeof parse>>, action: string) =>
  [...new Set(grant(r, action).flatMap((e) => String(e.meta?.requires).split(', ').filter(Boolean)))].sort();
const auth = `/** @guard caller role */ export function requireRole(p:any, allowed:string[]) {if(!allowed.includes(p.role)) throw new Error('forbidden');}`;
test('review 1: arguments come from the refusing predicate, including scalar, some and rest roles', async () => {
  const r = await parse({
    'auth.ts': `/** @guard caller role */ export function requireScalarRole(p:any, role:string, message:string){if(p.role!==role)throw new Error(message);}
 /** @guard caller role */ export function requireSomeRole(p:any, allowed:string[], message:string){if(!p.roles.some(r=>allowed.includes(r)))throw new Error(message);}
 /** @guard caller role */ export function requireRestRole(p:any,...roles:string[]){if(!roles.includes(p.role))throw new Error('forbidden');}`,
    'service.ts': `import {requireScalarRole,requireSomeRole,requireRestRole}from './auth';const ADMIN='app.admin';const APPROVERS=['app.approver'];export function publish(p:any){requireScalarRole(p,ADMIN,'Only admins may publish');}export function approve(p:any){requireSomeRole(p,APPROVERS,'No access');}export function either(p:any){requireRestRole(p,'app.admin','app.approver');}`,
  });
  assert.deepEqual(roles(r, 'publish'), ['app.admin']);
  assert.deepEqual(roles(r, 'approve'), ['app.approver']);
  assert.deepEqual(roles(r, 'either'), ['app.admin', 'app.approver']);
});
test('review 2: alternative calls retain all evidence and unread calls cannot erase or complete a list', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';const A=['app.admin'],B=['app.approver'];export function branch(p:any,x:boolean){if(x)requireRole(p,A);else requireRole(p,B);}export function unknown(p:any){requireRole(p,A);requireRole(p,runtime());}`,
  });
  assert.equal(grant(r, 'branch')[0]?.meta?.requires, '');
  assert.deepEqual(
    JSON.parse(String(grant(r, 'branch')[0]?.meta?.requiresChecks)).map((c: any) => c.roles),
    [['app.admin'], ['app.approver']],
  );
  assert.equal(grant(r, 'unknown')[0]?.meta?.requires, 'app.admin');
  assert.equal(JSON.parse(String(grant(r, 'unknown')[0]?.meta?.requiresChecks))[0]?.rolesRead, false);
  assert.equal(grant(r, 'unknown')[0]?.meta?.requiresVia, undefined);
});
test('review 2 route: a direct route check keeps precedence over the handler inherited check', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';export function approve(p:any){requireRole(p,['app.approver']);}`,
    'routes.ts': `import{Router}from 'express';import{requireRole}from './auth';import{approve}from './service';const router=Router();router.post('/orders',req=>{requireRole(req.user,['app.admin']);approve(req.user);});`,
  });
  const e = r.graph.edges.find(
    (e) => e.kind === 'guards' && e.to === 'orders::route::POST /orders' && e.meta?.requires === 'app.admin',
  );
  assert.ok(e);
  assert.ok(
    !r.graph.edges.some(
      (e) => e.kind === 'guards' && e.to === 'orders::route::POST /orders' && e.meta?.requires === 'app.approver',
    ),
  );
});
test('review 3: request payload and target-record roles never grant caller access', async () => {
  const r = await parse({
    'service.ts': `const ROLES={member:'app.member',admin:'app.admin'}as const;interface User{role:string}export function invite(req:any){if(req.body.role!==ROLES.member)throw new Error('invalid');}export function removeUser(target:User){if(target.role!==ROLES.member)throw new Error('invalid');}export function update(role:User){if(role.role!==ROLES.member)throw new Error('invalid');}export function admin(req:any){if(req.user.role!==ROLES.admin)throw new Error('forbidden');}`,
  });
  for (const a of ['invite', 'removeUser', 'update']) assert.equal(grant(r, a).length, 0, a);
  assert.deepEqual(roles(r, 'admin'), ['app.admin']);
});
test('review 4: nested refusal remains conditional and never grants its role unconditionally', async () => {
  const r = await parse({
    'service.ts': `const ROLES={cfo:'app.cfo'}as const;export function approve(principal:any,total:number){if(total>10000){if(principal.role!==ROLES.cfo)throw new Error('forbidden');}}export function always(principal:any){if(principal.role!==ROLES.cfo)throw new Error('forbidden');}export function escaped(principal:any,x:boolean){if(principal.role!==ROLES.cfo){if(x)return true;throw new Error('forbidden');}}`,
  });
  assert.ok(!roles(r, 'approve').includes('app.cfo'));
  assert.deepEqual(roles(r, 'always'), ['app.cfo']);
  assert.equal(grant(r, 'escaped').length, 0);
});
test('review 5: mutating a list or its alias keeps roles unread', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';const A=['app.admin'];if(flag)A.push('app.approver');const B=['app.admin'];const ALIAS=B;ALIAS.splice(0,1);export function first(p:any){requireRole(p,A);}export function second(p:any){requireRole(p,B);}export function safe(p:any){const C=['app.approver'];requireRole(p,C);}`,
  });
  for (const a of ['first', 'second']) assert.equal(grant(r, a)[0]?.meta?.requires, '', a);
  assert.deepEqual(roles(r, 'safe'), ['app.approver']);
});
test('review 6: module aliases use module scope and every destructured binding shadows imports', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';const ADMIN=['app.admin'];const APPROVERS=ADMIN;export function module(p:any){const ADMIN=['other'];requireRole(p,APPROVERS);}export function shadow({principal,ADMIN}:any){requireRole(principal,ADMIN);}`,
  });
  assert.deepEqual(roles(r, 'module'), ['app.admin']);
  assert.equal(grant(r, 'shadow')[0]?.meta?.requires, '');
});
test('review 7: delegated role predicates preserve a guard without Role in its name; columns do not', async () => {
  const r = await parse({
    'auth.ts': `export function hasAnyRole(p:any,allowed:string[]){return allowed.some(r=>p.roles.includes(r));}/** @guard approver */export function requireApprover(p:any,allowed:string[]){if(!hasAnyRole(p,allowed))throw new Error('forbidden');}/** @guard columns */export function requireColumns(row:any,columns:string[]){if(columns.some(c=>!row[c]))throw new Error('missing');}`,
    'service.ts': `import{requireApprover,requireColumns}from './auth';const APPROVERS=['app.approver'];const KEYS=['id','status'];export function approve(p:any){requireApprover(p,APPROVERS);}export function sort(row:any){requireColumns(row,KEYS);}`,
  });
  assert.deepEqual(roles(r, 'approve'), ['app.approver']);
  assert.equal(grant(r, 'sort').length, 0);
});
test('review 8: inline handlers use the imported guard identity among same-named guards', async () => {
  const r = await parse({
    'auth-a.ts': auth,
    'auth-b.ts': auth,
    'routes.ts': `import{Router}from 'express';import{requireRole}from './auth-a';const router=Router();router.post('/orders',req=>{requireRole(req.user,['app.approver']);});`,
  });
  const es = r.graph.edges.filter(
    (e) => e.kind === 'guards' && e.to === 'orders::route::POST /orders' && e.meta?.requires === 'app.approver',
  );
  assert.equal(es.length, 1);
  assert.ok(es[0]!.from.includes('auth-a.ts'));
});

test('fixed-role helpers, reversed comparisons, list-first membership and forwarded imports keep literal roles', async () => {
  const r = await parse({
    'roles.ts': `export const ROLES=['app.approver']as const;export const ROLE='app.approver';`,
    'barrel.ts': `import{ROLES,ROLE}from './roles';export{ROLES,ROLE};`,
    'service.ts': `import{ROLES,ROLE}from './barrel';/** @guard approver role */export function requireApproverRole(p:any){if(p.role!==ROLE)throw new Error('forbidden');}export function fixed(p:any){requireApproverRole(p);}export function reverse(principal:any){if(ROLE!==principal.role)throw new Error('forbidden');}export function listFirst(principal:any){if(!ROLES.includes(principal.role))throw new Error('forbidden');}`,
  });
  for (const action of ['fixed', 'reverse', 'listFirst']) assert.deepEqual(roles(r, action), ['app.approver'], action);
});

test('mutating an imported alias invalidates the source list for every reader', async () => {
  const r = await parse({
    'auth.ts': auth,
    'roles.ts': `export const ALLOWED=['app.admin'];`,
    'mutate.ts': `import{ALLOWED as A}from './roles';A.push('app.approver');`,
    'service.ts': `import{requireRole}from './auth';import{ALLOWED}from './roles';export function approve(p:any){requireRole(p,ALLOWED);}`,
  });
  assert.equal(grant(r, 'approve')[0]?.meta?.requires, '');
});

test('final gate: separate conditional role checks are not an unconditional may-union', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';const BASE=['app.manager','app.admin'];const ADMIN=['app.admin'];export function approve(p:any,limit:number){requireRole(p,BASE);if(limit>100)requireRole(p,ADMIN);}export function repeated(p:any){requireRole(p,ADMIN);requireRole(p,ADMIN);}`,
  });
  assert.equal(grant(r, 'approve')[0]?.meta?.requires, 'app.manager, app.admin');
  const checks = JSON.parse(String(grant(r, 'approve')[0]?.meta?.requiresChecks));
  assert.deepEqual(checks[0]?.roles, ['app.admin']);
  assert.equal(checks[0]?.when, 'limit>100');
  assert.deepEqual(roles(r, 'repeated'), ['app.admin']);
  assert.equal(JSON.parse(String(grant(r, 'repeated')[0]?.meta?.requiresChecks)).length, 1);
});
test('final gate: nested registered handlers own their checks and never guard their registration function', async () => {
  const r = await parse({
    'auth.ts': auth,
    'routes.ts': `import{Router}from 'express';import{requireRole}from './auth';export function register(router:any){router.post('/orders',req=>{requireRole(req.user,['app.approver']);});router.post('/accounts',req=>{requireRole(req.user,['app.admin']);});}export function transact(principal:any){return withTx(async()=>{requireRole(principal,['app.approver']);});}export function direct(principal:any){requireRole(principal,['app.approver']);}`,
  });
  assert.equal(grant(r, 'register').length, 0);
  assert.ok(!r.graph.edges.some((e) => e.kind === 'guards' && e.to.endsWith('::register')));
  assert.deepEqual(roles(r, 'transact'), ['app.approver']);
  assert.deepEqual(roles(r, 'direct'), ['app.approver']);
  const onOrders = r.graph.edges.filter(
    (e) => e.kind === 'guards' && e.to === 'orders::route::POST /orders' && e.meta?.requires === 'app.approver',
  );
  assert.equal(onOrders.length, 1);
});

test('final gate: returned mock handler callbacks do not grant access to their factory', async () => {
  const r = await parse({
    'auth.ts': auth,
    'handlers.ts': `import{http}from 'msw';import{requireRole}from './auth';export function orderHandlers(db:any){return[http.get('/orders',({request})=>{requireRole(request,['app.viewer']);}),http.post('/orders/:id/approve',({request})=>{requireRole(request,['app.approver']);})];}`,
  });
  assert.equal(grant(r, 'orderHandlers').length, 0);
  assert.ok(!r.graph.edges.some((e) => e.kind === 'guards' && e.to.endsWith('::orderHandlers')));
});

test('application gate: a sole returned wrapper callback remains the action body', async () => {
  const r = await parse({
    'auth.ts': auth,
    'service.ts': `import{requireRole}from './auth';const APPROVERS=['app.approver'];export function approve(principal:any){return handle(async()=>{requireRole(principal,APPROVERS);await save();});}export const arrow=(principal:any)=>handle(async()=>{requireRole(principal,APPROVERS);});export function nested(principal:any){return handle(async()=>{return withTx(async()=>{requireRole(principal,APPROVERS);});});}export function local(){return handle(async(req:any)=>{const ALLOWED=['app.reviewer'];requireRole(req.user,ALLOWED);});}export function direct(){return handle(async(req:any)=>{if(req.user.role!=='app.admin')throw new Error('forbidden');});}export function factory(principal:any){const callback=()=>requireRole(principal,APPROVERS);return callback;}export function siblings(principal:any){return handle(async()=>requireRole(principal,APPROVERS),async()=>requireRole(principal,['app.admin']));}`,
  });
  for (const action of ['approve', 'arrow', 'nested']) assert.deepEqual(roles(r, action), ['app.approver'], action);
  assert.deepEqual(roles(r, 'local'), ['app.reviewer']);
  assert.deepEqual(roles(r, 'direct'), ['app.admin']);
  for (const action of ['factory', 'siblings']) assert.equal(grant(r, action).length, 0, action);
});

test('role edges carry resolved call or refusing-comparison evidence', async () => {
  const r = await parse({
    'auth.ts': auth,
    'unused.ts': auth,
    'service.ts': `import{requireRole}from './auth';export function approve(principal:any){requireRole(principal,['app.approver']);}export function direct(principal:any){if(principal.role!=='app.admin')throw new Error('forbidden');}export function observe(principal:any){if(principal.role==='app.admin')log();}`,
  });
  for (const action of ['approve', 'direct']) {
    const edge = grant(r, action)[0];
    assert.equal(edge?.resolution?.status, 'resolved', action);
    assert.equal(edge?.resolution?.confidence, 'HIGH', action);
  }
  assert.equal(grant(r, 'direct')[0]?.resolution?.technique, 'precondition');
  assert.ok(grant(r, 'approve')[0]?.from.includes('auth.ts'));
  assert.equal(grant(r, 'observe').length, 0);
  assert.ok(!r.graph.edges.some((e) => e.kind === 'guards' && e.from.includes('unused.ts')));
});

test('application gate: controller-delegated routes inherit the wrapped handler role check', async () => {
  const r = await parse({
    'auth.ts': auth,
    'handler.ts': `import{requireRole}from './auth';const ROLES={approve:['app.approver']}as const;function handleAction(action:any){return action();}export function approveRequest(request:any){return handleAction(async()=>{requireRole(request.user,ROLES.approve);return{accepted:true};});}export function reviewRequest(request:any){return handleAction(async()=>{if(request.user.role!=='app.reviewer')throw new Error('forbidden');return{accepted:true};});}export function summaryRequest(){return{ready:true};}`,
    'controller.ts': `import{Controller,Post,Get,Req}from '@nestjs/common';import{approveRequest,reviewRequest,summaryRequest}from './handler';@Controller('orders')export class OrdersController{@Post(':id/approve')approve(@Req()request:any){return approveRequest(request);}@Post(':id/review')review(@Req()request:any){return reviewRequest(request);}@Get('summary')summary(){return summaryRequest();}}`,
  });
  const route = r.graph.nodes.find((n) => n.kind === 'route' && n.name.includes('approve'));
  assert.ok(route);
  const edges = r.graph.edges.filter((e) => e.kind === 'guards' && e.to === route.id);
  assert.equal(edges.length, 1);
  assert.equal(edges[0]?.meta?.requires, 'app.approver');
  assert.equal(edges[0]?.meta?.via, 'handler');
  assert.ok(String(edges[0]?.meta?.handler).endsWith('::approveRequest'));
  assert.equal(edges[0]?.resolution?.status, 'resolved');
  assert.deepEqual(roles(r, 'approveRequest'), ['app.approver']);
  const review = r.graph.nodes.find((n) => n.kind === 'route' && n.name.includes('review'));
  assert.ok(review);
  const comparison = r.graph.edges.find((e) => e.kind === 'guards' && e.to === review.id);
  assert.equal(comparison?.meta?.requires, 'app.reviewer');
  assert.equal(comparison?.meta?.via, 'handler');
  assert.equal(comparison?.resolution?.status, 'resolved');
  const summary = r.graph.nodes.find((n) => n.kind === 'route' && n.name.includes('summary'));
  assert.ok(summary);
  assert.ok(!r.graph.edges.some((e) => e.kind === 'guards' && e.to === summary.id));
});

test('role-actions example keeps its delegated route and wrapped handler role checks', async () => {
  const root = fileURLToPath(new URL('../../../examples/role-actions/', import.meta.url));
  const r = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  const route = r.graph.nodes.find((n) => n.kind === 'route');
  assert.ok(route);
  const edges = r.graph.edges.filter((e) => e.kind === 'guards' && e.to === route.id);
  assert.equal(edges.length, 1);
  assert.equal(edges[0]?.meta?.requires, 'app.approver');
  assert.equal(edges[0]?.meta?.via, 'handler');
  assert.equal(edges[0]?.resolution?.status, 'resolved');
  assert.deepEqual(roles(r, 'approveOrderRequest'), ['app.approver']);
});

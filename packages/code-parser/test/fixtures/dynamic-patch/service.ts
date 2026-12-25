import {Repositories, requirePendingOrder} from './repository';
      export async function activate(existing: any) { return withTx(async (repos: Repositories) => {
        if(existing.status !== 'ACTIVE') await repos.orders.updateOrder(existing.id, existing.status, {status:'ACTIVE'});
      }); }
      export async function approve(order: any) { return withTx(async (repos: Repositories) => {
        requirePendingOrder(order); await repos.orders.updateOrder(order.id, order.status, {status:'ACTIVE'});
      }); }
      export async function other(order: any, another: any) { return withTx(async (repos: Repositories) => {
        requirePendingOrder(another); await repos.orders.updateOrder(order.id, another.status, {status:'ACTIVE'});
      }); }

import { ExpressionStore } from './repository';
const expressions = new ExpressionStore();
export async function activateExpression(existing: any) {
  if (existing.status !== 'ACTIVE') return expressions.updateExpression(existing.id, existing.status, { status: 'ACTIVE' });
}
export async function approveExpression(order: any) {
  requirePendingOrder(order);
  return expressions.updateExpression(order.id, order.status, { status: 'ACTIVE' });
}
export function createDefault() { return expressions.createAccount({ id: 'account-1', name: 'Sample account' }); }
export function createExplicit() { return expressions.createAccount({ id: 'account-2', name: 'Sample account', status: 'ACTIVE' }); }

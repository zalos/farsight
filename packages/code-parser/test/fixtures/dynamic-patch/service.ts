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
      
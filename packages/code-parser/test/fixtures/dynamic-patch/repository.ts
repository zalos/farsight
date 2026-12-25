export interface Store { updateOrder(id: string, from: string, patch: any): unknown }
export interface Repositories { orders: Store }
export class SqlStore implements Store {
  updateOrder(id: string, from: string, patch: any) {
    // begin patch
    const sets = Object.keys(patch).map((key, i) => key + ' = $' + (i + 3)).join(', ');
    return pool.query('UPDATE orders SET ' + sets + ' WHERE id = $1 AND status = $2', [id, from, ...Object.values(patch)]);
    // end patch
  }
}
export function requirePendingOrder(order: any) {
  if (order.status !== 'PENDING') throw new Error('pending only');
}

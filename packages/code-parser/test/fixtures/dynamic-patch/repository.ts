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

export class ExpressionStore {
  updateExpression(id: string, from: string, patch: any) {
    return pool.query(`UPDATE orders SET
      status = COALESCE($2, status),
      linked_via = COALESCE($3, linked_via),
      order_id = CASE WHEN $4 THEN $5::uuid ELSE order_id END
      WHERE id = $1 AND status = $6 RETURNING *`,
      [id, patch.status ?? null, patch.linkedVia ?? null, patch.orderId !== undefined, patch.orderId ?? null, from]);
  }
  createAccount(input: any) {
    return pool.query(`INSERT INTO accounts(id, name, status, sync_status) VALUES($1,$2,$3,'PENDING')`,
      [input.id ?? randomUUID(), input.name, input.status ?? 'PENDING_VERIFICATION']);
  }
}

export async function connect() {
  await db.pool.connect();
  db.client.release();
  await prisma.$transaction(async () => {});
  db.audit.flush();
}

export function listOrders() {
  return db.orders.findMany();
}

export function payOrder(id: string) {
  return db.orders.update({ id }, { status: 'PAID' });
}

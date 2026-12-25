export function formatOrder(order: any) { return String(order.id); }
export function allowOrder(order: any) { return Boolean(order.ready); }
export function compareOrders(a: any, b: any) { return a.id - b.id; }
export function saveOrder(order: any) { return order; }
export function onlyType(order: any) { return order; }
export function onlyText(order: any) { return order; }

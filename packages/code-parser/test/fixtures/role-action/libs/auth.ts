/** @guard caller role */
export function requireRole(principal: any, allowed: readonly string[]) {
  if (!allowed.includes(principal.role)) throw new Error('forbidden');
}
/** @guard required columns */
export function requireColumns(order: any, columns: readonly string[]) {
  if (columns.some(column => order[column] === undefined)) throw new Error('missing column');
}

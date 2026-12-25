/** @guard caller role */
export function requireRole(principal: any, allowed: readonly string[]) {
  if (!allowed.includes(principal.role)) throw new Error('forbidden');
}
export function handleAction<T>(action: () => T): T {
  return action();
}

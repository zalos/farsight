const ACTION_ROLES = { approve: ['app.approver'] } as const;

/** @guard caller role */
export function requireReviewRole(principal: { role: string }, allowed: readonly string[]) {
  if (!allowed.includes(principal.role)) throw new Error('forbidden');
}

function handleAction<T>(action: () => Promise<T>): Promise<T> {
  return action();
}

/** @business Approve an order review request */
export function approveOrderRequest(request: { user: { role: string } }) {
  return handleAction(async () => {
    requireReviewRole(request.user, ACTION_ROLES.approve);
    return { accepted: true };
  });
}

import { requireRole } from './auth';

const REVIEWERS = ['app.reviewer'] as const;
const APPROVERS = ['app.approver'] as const;

/** @business Review an order */
export function reviewOrder(session: any, body: any) {
  const op = requireRole(session, REVIEWERS);
  if (body.activate) requireRole(op, APPROVERS);
}

/** @business Archive an order */
export function archiveOrder(session: any) {
  const op = requireRole(session, REVIEWERS);
  requireRole(op, APPROVERS);
}

/** @business Inspect an order */
export function inspectOrder(session: any) {
  requireRole(session, REVIEWERS);
}

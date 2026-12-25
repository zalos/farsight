import { handleAction, requireRole } from './auth';
const REVIEWERS = ['app.reviewer'] as const;
const APPROVERS = ['app.approver'] as const;
/** @business Review an order */
export function reviewOrder(principal: any, body: any) {
  requireRole(principal, REVIEWERS);
  if (body.activate) requireRole(principal, APPROVERS);
}
export function twoChecks(principal: any) {
  requireRole(principal, REVIEWERS);
  requireRole(principal, APPROVERS);
}
export function eitherCase(principal: any, body: any) {
  if (body.activate) requireRole(principal, APPROVERS);
  else requireRole(principal, REVIEWERS);
}
export function wrappedOrder(principal: any) {
  return handleAction(async () => {
    requireRole(principal, REVIEWERS);
  });
}

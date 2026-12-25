import { OPS_ACTION_ROLES, SORT_KEYS } from '@sample/schemas';
import { requireRole, requireColumns } from '../auth';
const ORDER_ROLES = { approve: OPS_ACTION_ROLES.approve } as const;
const APPROVER_ROLES = ORDER_ROLES.approve;
/** @business Approve an order */
export function approveOrder(principal: any) { requireRole(principal, APPROVER_ROLES); }
export function approveDirect(principal: any) { requireRole(principal, OPS_ACTION_ROLES.approve); }
export function sortOrders(order: any) { requireColumns(order, SORT_KEYS); }
export function unreadOrder(principal: any, runtimeRoles: readonly string[]) { requireRole(principal, runtimeRoles); }

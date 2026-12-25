import * as common from '@nestjs/common';
import { requireSignedIn } from './auth';
export function parseId(value: string) { return Number(value); }
export function InjectLogger(name: string) { registerMeta(name); return () => {}; }
export function registerMeta(name: string) { return name; }
export const DirectUser = common.createParamDecorator((_data: unknown, ctx: any) => {
  const req = ctx.switchToHttp().getRequest();
  requireSignedIn(req);
  return req.user;
});
/** @guard The caller is an administrator */
export const AdminUser = common.createParamDecorator((_data: unknown, ctx: any) => {
  if (!ctx.switchToHttp().getRequest().admin) throw new Error('Administrator required');
});
export const CastUser = common.createParamDecorator(((_data: unknown, ctx: any) => requireSignedIn(ctx)) as any);
function namedUser(_data: unknown, ctx: any) { requireSignedIn(ctx); return ctx.user; }
export const namedUserAlias = namedUser;
export const NamedUser = common.createParamDecorator(namedUser);
export function FunctionUser() { return common.createParamDecorator((_data: unknown, ctx: any) => requireSignedIn(ctx)); }
export const NoCallback = common.createParamDecorator();

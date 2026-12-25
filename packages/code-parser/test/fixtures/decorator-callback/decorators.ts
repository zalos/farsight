import { createParamDecorator, applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { readUser, RolesGuard } from './auth';
export const CurrentUser = createParamDecorator((data: unknown, ctx: ExecutionContext) => {
  return readUser(ctx.switchToHttp().getRequest());
});
export function Roles(...roles: string[]) {
  return applyDecorators(SetMetadata('roles', roles), UseGuards(RolesGuard));
}
export const NoCallback = createParamDecorator();
function ordinaryFactory(run: () => unknown) { return run; }
export const Ordinary = ordinaryFactory(() => readUser({ user: 'example' }));

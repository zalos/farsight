import { createParamDecorator } from '@nestjs/common';
import { requireSignedIn } from './auth';
export default createParamDecorator((_data: unknown, ctx: any) => requireSignedIn(ctx));

import { Controller, Get, Post, Param, Body, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from './barrel';
import { RolesGuard } from './auth';
import { RequireActive } from './decorators';
export function renderOrder(id: string, user: unknown) { return { id, user }; }
@Controller('orders')
export class OrdersController {
  @Get(':id')
  @Roles('app.reviewer')
  @UseGuards(RolesGuard)
  one(@CurrentUser() user: User, @Param('id') id: string, @RequireActive() active: unknown) {
    return renderOrder(id, user);
  }
  @Post()
  create(@Body() body: unknown) { return body; }
}

import { Query, Transform } from '@nestjs/common';
import * as review from './review';
import DefaultUser from './default';
import { CurrentUser as OtherUser } from './other';
class Pipe { constructor(read: unknown) {} }
@Controller('review')
export class ReviewController {
  @Get('arguments')
  @Transform(review.parseId)
  arguments(@Query('id', new Pipe(review.parseId)) id: number, @Transform(review.parseId) other: number) { return id + other; }
  @Get('factory')
  factory(@review.InjectLogger('a') log: unknown, @OtherUser() other: unknown) { return log; }
  @Get('direct')
  direct(@review.DirectUser() user: unknown) { return user; }
  @Get('admin')
  admin(@review.AdminUser() user: unknown) { return user; }
  @Get('forms')
  forms(@review.CastUser() cast: unknown, @review.NamedUser() named: unknown, @review.FunctionUser() fn: unknown, @DefaultUser() def: unknown) { return def; }
}
export class PlainService {
  log(@review.InjectLogger('plain') log: unknown) { return log; }
}

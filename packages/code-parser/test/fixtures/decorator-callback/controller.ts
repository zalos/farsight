import { Controller, Get, Post, Param, Body, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from './barrel';
import { RolesGuard } from './auth';
export function renderOrder(id: string, user: unknown) { return { id, user }; }
@Controller('orders')
export class OrdersController {
  @Get(':id')
  @Roles('app.reviewer')
  @UseGuards(RolesGuard)
  one(@CurrentUser() user: User, @Param('id') id: string) {
    return renderOrder(id, user);
  }
  @Post()
  create(@Body() body: unknown) { return body; }
}

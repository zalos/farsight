import { Controller, Post, Req } from '@nestjs/common';
import { approveOrderRequest } from './handler';

@Controller('api/order-review')
export class OrderReviewController {
  @Post(':id/approve')
  approve(@Req() request: any) {
    return approveOrderRequest(request);
  }
}

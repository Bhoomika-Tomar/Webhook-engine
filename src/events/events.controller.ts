import {
  Controller,
  Get,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WebhookEvent } from './webhook-event.schema';

@Controller('api/events')
export class EventsController {
  constructor(
    @InjectModel(WebhookEvent.name)
    private readonly events: Model<WebhookEvent>,
  ) {}

  @Get()
  async list(@Headers('x-tenant-id') tenantId?: string) {
    if (!tenantId) {
      throw new UnauthorizedException('x-tenant-id is required');
    }
    return this.events
      .find({ tenantId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean<WebhookEvent[]>()
      .exec();
  }
}

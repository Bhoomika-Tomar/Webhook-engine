import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { Model } from 'mongoose';
import { createHmac, timingSafeEqual } from 'crypto';
import { IsObject, IsString } from 'class-validator';
import { TenantsService } from '../tenants/tenants.service';
import { WebhookEvent } from '../events/webhook-event.schema';
import type { TenantRequest } from '../common/request.types';

class WebhookDto {
  @IsString()
  eventType!: string;

  @IsObject()
  payload!: Record<string, unknown>;
}

@Controller('webhooks')
export class WebhooksController {
  constructor(
    private readonly tenants: TenantsService,
    @InjectModel(WebhookEvent.name)
    private readonly events: Model<WebhookEvent>,
    @InjectQueue('webhook-events') private readonly queue: Queue,
  ) {}

  @Post(':source')
  @HttpCode(202)
  async ingest(
    @Param('source') source: string,
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Headers('x-event-id') externalEventId: string | undefined,
    @Headers('x-signature') signature: string | undefined,
    @Body() body: WebhookDto,
    @Req() request: TenantRequest,
  ) {
    if (!tenantId || !externalEventId || !signature) {
      throw new UnauthorizedException(
        'x-tenant-id, x-event-id and x-signature are required',
      );
    }
    const tenant = await this.tenants.findRequired(tenantId);
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    if (!this.validSignature(rawBody, tenant.webhookSecret, signature)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    if (!body.eventType || !body.payload || typeof body.payload !== 'object') {
      throw new BadRequestException(
        'Body must include eventType and payload object',
      );
    }

    try {
      const event = await this.events.create({
        tenantId,
        source,
        externalEventId,
        eventType: body.eventType,
        payload: body.payload,
        status: 'queued',
      });
      await this.queue.add(
        'process-event',
        { eventId: event._id.toString(), tenantId },
        {
          jobId: `${tenantId}:${source}:${externalEventId}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 1000,
          removeOnFail: false,
        },
      );
      return { accepted: true, duplicate: false, eventId: event._id };
    } catch (error) {
      if (this.isDuplicateKey(error)) {
        const existing = await this.events
          .findOne({ tenantId, source, externalEventId })
          .lean<WebhookEvent & { _id: unknown }>()
          .exec();
        return { accepted: true, duplicate: true, eventId: existing?._id };
      }
      throw error;
    }
  }

  private validSignature(
    rawBody: Buffer,
    secret: string,
    signature: string,
  ): boolean {
    const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    const provided = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    return (
      provided.length === expectedBuffer.length &&
      timingSafeEqual(provided, expectedBuffer)
    );
  }

  private isDuplicateKey(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: number }).code === 11000,
    );
  }
}

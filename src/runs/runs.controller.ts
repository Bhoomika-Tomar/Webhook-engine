import {
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { Model, Types } from 'mongoose';
import { AutomationRun } from './automation-run.schema';
import { WebhookEvent } from '../events/webhook-event.schema';

@Controller('api/runs')
export class RunsController {
  constructor(
    @InjectModel(AutomationRun.name)
    private readonly runs: Model<AutomationRun>,
    @InjectModel(WebhookEvent.name)
    private readonly events: Model<WebhookEvent>,
    @InjectQueue('webhook-events') private readonly queue: Queue,
  ) {}

  @Get()
  async list(@Headers('x-tenant-id') tenantId?: string) {
    if (!tenantId) {
      throw new UnauthorizedException('x-tenant-id is required');
    }
    return this.runs
      .find({ tenantId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean<AutomationRun[]>()
      .exec();
  }

  @Post(':id/replay')
  async replay(
    @Headers('x-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    if (!tenantId) {
      throw new UnauthorizedException('x-tenant-id is required');
    }
    const run = await this.runs
      .findOne({ _id: id, tenantId })
      .lean<AutomationRun & { eventId: Types.ObjectId }>()
      .exec();
    if (!run || run.status !== 'failed') {
      return {
        queued: false,
        reason: 'Only failed runs owned by this tenant can be replayed',
      };
    }
    await this.events
      .updateOne(
        { _id: run.eventId, tenantId },
        { $set: { status: 'queued' }, $unset: { lastError: '' } },
      )
      .exec();
    await this.queue.add(
      'process-event',
      { eventId: run.eventId.toString(), tenantId, replayOfRunId: id },
      {
        jobId: `replay:${id}:${Date.now()}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: false,
      },
    );
    return { queued: true };
  }
}

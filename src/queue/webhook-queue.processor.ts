import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { AutomationEngineService } from './automation-engine.service';

export type WebhookJob = {
  eventId: string;
  tenantId: string;
  replayOfRunId?: string;
};

@Processor('webhook-events', { concurrency: 5 })
export class WebhookQueueProcessor extends WorkerHost {
  constructor(private readonly engine: AutomationEngineService) {
    super();
  }

  async process(job: Job<WebhookJob>): Promise<void> {
    await this.engine.processEvent(
      job.data.eventId,
      job.data.tenantId,
      job.data.replayOfRunId,
    );
  }
}

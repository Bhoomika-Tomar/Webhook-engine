import './load-env';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MongooseModule } from '@nestjs/mongoose';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { Tenant, TenantSchema } from './tenants/tenant.schema';
import {
  AutomationRule,
  AutomationRuleSchema,
} from './rules/automation-rule.schema';
import {
  WebhookEvent,
  WebhookEventSchema,
} from './events/webhook-event.schema';
import {
  AutomationRun,
  AutomationRunSchema,
} from './runs/automation-run.schema';
import {
  ActionExecution,
  ActionExecutionSchema,
} from './actions/action-execution.schema';
import { TenantsService } from './tenants/tenants.service';
import { RulesService } from './rules/rules.service';
import { WebhooksController } from './webhooks/webhooks.controller';
import { WebhookQueueProcessor } from './queue/webhook-queue.processor';
import { AutomationEngineService } from './queue/automation-engine.service';
import { ActionsService } from './actions/actions.service';
import { RunsController } from './runs/runs.controller';
import { EventsController } from './events/events.controller';
import { SeedController } from './seed/seed.controller';
import { RulesController } from './rules/rules.controller';

const redisHost = process.env.REDIS_HOST ?? 'localhost';
const redisPort = Number(process.env.REDIS_PORT ?? 6379);

@Module({
  imports: [
    ServeStaticModule.forRoot({ rootPath: join(__dirname, '..', 'public') }),
    MongooseModule.forRoot(
      process.env.MONGO_URI ?? 'mongodb://localhost:27017/debales-webhooks',
    ),
    MongooseModule.forFeature([
      { name: Tenant.name, schema: TenantSchema },
      { name: AutomationRule.name, schema: AutomationRuleSchema },
      { name: WebhookEvent.name, schema: WebhookEventSchema },
      { name: AutomationRun.name, schema: AutomationRunSchema },
      { name: ActionExecution.name, schema: ActionExecutionSchema },
    ]),
    BullModule.forRoot({ connection: { host: redisHost, port: redisPort } }),
    BullModule.registerQueue({ name: 'webhook-events' }),
  ],
  controllers: [
    WebhooksController,
    RunsController,
    EventsController,
    SeedController,
    RulesController,
  ],
  providers: [
    TenantsService,
    RulesService,
    AutomationEngineService,
    WebhookQueueProcessor,
    ActionsService,
  ],
})
export class AppModule {}

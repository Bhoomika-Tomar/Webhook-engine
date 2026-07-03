import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AutomationRun } from '../runs/automation-run.schema';
import { WebhookEvent } from '../events/webhook-event.schema';
import { RulesService } from '../rules/rules.service';
import { ActionsService } from '../actions/actions.service';

@Injectable()
export class AutomationEngineService {
  constructor(
    @InjectModel(WebhookEvent.name)
    private readonly events: Model<WebhookEvent>,
    @InjectModel(AutomationRun.name)
    private readonly runs: Model<AutomationRun>,
    private readonly rules: RulesService,
    private readonly actions: ActionsService,
  ) {}

  async processEvent(
    eventId: string,
    tenantId: string,
    replayOfRunId?: string,
  ): Promise<void> {
    const event = await this.events
      .findOne({ _id: eventId, tenantId })
      .lean<(WebhookEvent & { _id: Types.ObjectId }) | null>()
      .exec();
    if (!event) {
      return;
    }
    if (event.status === 'completed' && !replayOfRunId) {
      return;
    }

    await this.events
      .updateOne(
        { _id: event._id, tenantId },
        { $set: { status: 'processing' }, $inc: { attempts: 1 } },
      )
      .exec();
    const rules = await this.rules.matchingRules(
      tenantId,
      event.source,
      event.eventType,
      event.payload,
    );

    if (rules.length === 0) {
      await this.runs.create({
        tenantId,
        eventId: event._id,
        ruleName: 'No matching rule',
        status: 'ignored',
        result: { reason: 'No enabled rule matched' },
      });
      await this.events
        .updateOne(
          { _id: event._id, tenantId },
          { $set: { status: 'ignored' } },
        )
        .exec();
      return;
    }

    try {
      for (const rule of rules) {
        let run: AutomationRun & { _id: Types.ObjectId };
        const reusableRun = replayOfRunId
          ? null
          : await this.runs
              .findOne({
                tenantId,
                eventId: event._id,
                ruleId: rule._id,
                status: { $in: ['running', 'failed'] },
              })
              .exec();

        if (reusableRun) {
          await this.runs
            .updateOne(
              { _id: reusableRun._id, tenantId },
              {
                $set: { status: 'running', attempt: event.attempts + 1 },
                $unset: { error: '' },
              },
            )
            .exec();
          run = reusableRun;
        } else {
          run = await this.runs.create({
            tenantId,
            eventId: event._id,
            ruleId: rule._id,
            ruleName: rule.name,
            status: 'running',
            attempt: event.attempts + 1,
            result: replayOfRunId ? { replayOfRunId } : {},
          });
        }

        const outputs: Array<Record<string, unknown>> = [];
        for (let index = 0; index < rule.actions.length; index += 1) {
          outputs.push(
            await this.actions.execute(
              tenantId,
              run._id,
              rule.actions[index],
              index,
              { ...event.payload, eventType: event.eventType },
            ),
          );
        }
        await this.runs
          .updateOne(
            { _id: run._id, tenantId },
            {
              $set: {
                status: 'completed',
                result: { actionCount: outputs.length, outputs, replayOfRunId },
              },
              $unset: { error: '' },
            },
          )
          .exec();
      }
      await this.events
        .updateOne(
          { _id: event._id, tenantId },
          { $set: { status: 'completed' }, $unset: { lastError: '' } },
        )
        .exec();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.runs
        .updateMany(
          { tenantId, eventId: event._id, status: 'running' },
          { $set: { status: 'failed', error: message } },
        )
        .exec();
      await this.events
        .updateOne(
          { _id: event._id, tenantId },
          { $set: { status: 'failed', lastError: message } },
        )
        .exec();
      throw error;
    }
  }
}

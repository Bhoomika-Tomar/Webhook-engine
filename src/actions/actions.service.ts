import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ActionExecution } from './action-execution.schema';
import { RuleAction } from '../rules/automation-rule.schema';

@Injectable()
export class ActionsService {
  constructor(
    @InjectModel(ActionExecution.name)
    private readonly executions: Model<ActionExecution>,
  ) {}

  async execute(
    tenantId: string,
    runId: Types.ObjectId,
    action: RuleAction,
    actionIndex: number,
    payload: Record<string, unknown>,
  ) {
    const existing = await this.executions
      .findOne({ runId, actionIndex })
      .lean<ActionExecution>()
      .exec();
    if (existing?.status === 'completed') {
      return existing.output;
    }

    await this.executions.updateOne(
      { runId, actionIndex },
      {
        $set: {
          tenantId,
          runId,
          actionIndex,
          type: action.type,
          status: 'running',
          output: {},
          error: undefined,
        },
      },
      { upsert: true },
    );

    try {
      const output = this.dispatch(action, payload);
      await this.executions
        .updateOne(
          { runId, actionIndex },
          { $set: { status: 'completed', output }, $unset: { error: '' } },
        )
        .exec();
      return output;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.executions
        .updateOne(
          { runId, actionIndex },
          { $set: { status: 'failed', error: message } },
        )
        .exec();
      throw error;
    }
  }

  private dispatch(action: RuleAction, payload: Record<string, unknown>) {
    if (action.type === 'notify_sales') {
      return {
        delivered: true,
        channel: action.config.channel ?? '#sales',
        summary: `Notification queued for event ${this.safeString(payload.eventType ?? 'unknown')}`,
      };
    }
    if (action.type === 'crm_update') {
      return {
        updated: true,
        field: action.config.field ?? 'lastWebhookEvent',
        customer: this.getPath(payload, 'customer.email') ?? null,
      };
    }
    if (action.type === 'fail_intentionally') {
      throw new Error(
        this.safeString(action.config.reason ?? 'Intentional failure action'),
      );
    }
    throw new Error(`Unsupported action ${this.safeString(action.type)}`);
  }

  private getPath(payload: Record<string, unknown>, path: string): unknown {
    return path.split('.').reduce<unknown>((current, key) => {
      if (current && typeof current === 'object' && key in current) {
        return (current as Record<string, unknown>)[key];
      }
      return undefined;
    }, payload);
  }

  private safeString(value: unknown): string {
    if (typeof value === 'string') {
      return value;
    }
    if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value == null
    ) {
      return String(value);
    }
    return JSON.stringify(value);
  }
}

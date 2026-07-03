import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AutomationRule, RuleCondition } from './automation-rule.schema';

@Injectable()
export class RulesService {
  constructor(
    @InjectModel(AutomationRule.name)
    private readonly rules: Model<AutomationRule>,
  ) {}

  async matchingRules(
    tenantId: string,
    source: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<Array<AutomationRule & { _id: Types.ObjectId }>> {
    const candidates = await this.rules
      .find({ tenantId, source, eventType, enabled: true })
      .lean<Array<AutomationRule & { _id: Types.ObjectId }>>()
      .exec();
    return candidates.filter((rule) =>
      rule.conditions.every((condition) => this.matches(condition, payload)),
    );
  }

  async listForTenant(tenantId: string): Promise<AutomationRule[]> {
    return this.rules
      .find({ tenantId })
      .sort({ createdAt: -1 })
      .lean<AutomationRule[]>()
      .exec();
  }

  async seedDemoRules(): Promise<void> {
    await this.rules
      .deleteMany({ tenantId: { $in: ['tenant_acme', 'tenant_globex'] } })
      .exec();
    await this.rules.create([
      {
        tenantId: 'tenant_acme',
        name: 'High value Shopify order',
        source: 'shopify',
        eventType: 'order.created',
        conditions: [{ path: 'total', operator: 'gt', value: 500 }],
        actions: [
          {
            type: 'notify_sales',
            config: { channel: '#sales', message: 'High value order received' },
          },
          { type: 'crm_update', config: { field: 'lastHighValueOrder' } },
        ],
      },
      {
        tenantId: 'tenant_acme',
        name: 'Failure demo for replay',
        source: 'shopify',
        eventType: 'order.created',
        conditions: [
          { path: 'customer.email', operator: 'contains', value: 'fail' },
        ],
        actions: [
          { type: 'notify_sales', config: { channel: '#sales' } },
          {
            type: 'fail_intentionally',
            config: { reason: 'Demo downstream outage' },
          },
        ],
      },
      {
        tenantId: 'tenant_globex',
        name: 'Globex payment failure',
        source: 'stripe',
        eventType: 'payment.failed',
        conditions: [{ path: 'amount', operator: 'gt', value: 100 }],
        actions: [{ type: 'notify_sales', config: { channel: '#finance' } }],
      },
    ]);
  }

  private matches(
    condition: RuleCondition,
    payload: Record<string, unknown>,
  ): boolean {
    const actual = this.getPath(payload, condition.path);
    if (condition.operator === 'equals') {
      return actual === condition.value;
    }
    if (condition.operator === 'gt') {
      return Number(actual) > Number(condition.value);
    }
    if (condition.operator === 'contains') {
      return this.safeString(actual ?? '').includes(
        this.safeString(condition.value),
      );
    }
    return false;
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

  private getPath(payload: Record<string, unknown>, path: string): unknown {
    return path.split('.').reduce<unknown>((current, key) => {
      if (current && typeof current === 'object' && key in current) {
        return (current as Record<string, unknown>)[key];
      }
      return undefined;
    }, payload);
  }
}

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type Operator = 'equals' | 'gt' | 'contains';
export type ActionType = 'notify_sales' | 'crm_update' | 'fail_intentionally';
export type AutomationRuleDocument = HydratedDocument<AutomationRule>;

@Schema({ _id: false })
export class RuleCondition {
  @Prop({ required: true })
  path!: string;

  @Prop({ required: true, enum: ['equals', 'gt', 'contains'] })
  operator!: Operator;

  @Prop({ required: true, type: MongooseSchema.Types.Mixed })
  value!: unknown;
}

export const RuleConditionSchema = SchemaFactory.createForClass(RuleCondition);

@Schema({ _id: false })
export class RuleAction {
  @Prop({
    required: true,
    enum: ['notify_sales', 'crm_update', 'fail_intentionally'],
  })
  type!: ActionType;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  config!: Record<string, unknown>;
}

export const RuleActionSchema = SchemaFactory.createForClass(RuleAction);

@Schema({ timestamps: true })
export class AutomationRule {
  @Prop({ required: true, index: true })
  tenantId!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, index: true })
  source!: string;

  @Prop({ required: true, index: true })
  eventType!: string;

  @Prop({ default: true })
  enabled!: boolean;

  @Prop({ type: [RuleConditionSchema], default: [] })
  conditions!: RuleCondition[];

  @Prop({ type: [RuleActionSchema], default: [] })
  actions!: RuleAction[];
}

export const AutomationRuleSchema =
  SchemaFactory.createForClass(AutomationRule);
AutomationRuleSchema.index({
  tenantId: 1,
  source: 1,
  eventType: 1,
  enabled: 1,
});

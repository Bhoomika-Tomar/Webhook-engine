import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export type RunStatus = 'running' | 'completed' | 'failed' | 'ignored';
export type AutomationRunDocument = HydratedDocument<AutomationRun>;

@Schema({ timestamps: true })
export class AutomationRun {
  @Prop({ required: true, index: true })
  tenantId!: string;

  @Prop({
    required: true,
    type: Types.ObjectId,
    ref: 'WebhookEvent',
    index: true,
  })
  eventId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'AutomationRule' })
  ruleId?: Types.ObjectId;

  @Prop({ required: true })
  ruleName!: string;

  @Prop({
    required: true,
    enum: ['running', 'completed', 'failed', 'ignored'],
    index: true,
  })
  status!: RunStatus;

  @Prop({ default: 0 })
  attempt!: number;

  @Prop()
  error?: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  result!: Record<string, unknown>;
}

export const AutomationRunSchema = SchemaFactory.createForClass(AutomationRun);
AutomationRunSchema.index({ tenantId: 1, createdAt: -1 });

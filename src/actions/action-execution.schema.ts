import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import type { ActionType } from '../rules/automation-rule.schema';

export type ActionStatus = 'running' | 'completed' | 'failed';
export type ActionExecutionDocument = HydratedDocument<ActionExecution>;

@Schema({ timestamps: true })
export class ActionExecution {
  @Prop({ required: true, index: true })
  tenantId!: string;

  @Prop({
    required: true,
    type: Types.ObjectId,
    ref: 'AutomationRun',
    index: true,
  })
  runId!: Types.ObjectId;

  @Prop({ required: true })
  actionIndex!: number;

  @Prop({
    required: true,
    enum: ['notify_sales', 'crm_update', 'fail_intentionally'],
  })
  type!: ActionType;

  @Prop({ required: true, enum: ['running', 'completed', 'failed'] })
  status!: ActionStatus;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  output!: Record<string, unknown>;

  @Prop()
  error?: string;
}

export const ActionExecutionSchema =
  SchemaFactory.createForClass(ActionExecution);
ActionExecutionSchema.index({ runId: 1, actionIndex: 1 }, { unique: true });

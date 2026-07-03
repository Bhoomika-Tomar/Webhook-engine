import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type EventStatus =
  'queued' | 'processing' | 'completed' | 'failed' | 'ignored';
export type WebhookEventDocument = HydratedDocument<WebhookEvent>;

@Schema({ timestamps: true })
export class WebhookEvent {
  @Prop({ required: true, index: true })
  tenantId!: string;

  @Prop({ required: true, index: true })
  source!: string;

  @Prop({ required: true })
  externalEventId!: string;

  @Prop({ required: true, index: true })
  eventType!: string;

  @Prop({ required: true, type: MongooseSchema.Types.Mixed })
  payload!: Record<string, unknown>;

  @Prop({
    required: true,
    enum: ['queued', 'processing', 'completed', 'failed', 'ignored'],
    default: 'queued',
    index: true,
  })
  status!: EventStatus;

  @Prop()
  lastError?: string;

  @Prop({ default: 0 })
  attempts!: number;
}

export const WebhookEventSchema = SchemaFactory.createForClass(WebhookEvent);
WebhookEventSchema.index(
  { tenantId: 1, source: 1, externalEventId: 1 },
  { unique: true },
);
WebhookEventSchema.index({ tenantId: 1, createdAt: -1 });

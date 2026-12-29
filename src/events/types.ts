import { z } from "zod";
import type { RuntimeConfig } from "../config/env";
import type { Database } from "../db/client";
import type { AppLogger } from "../lib/logger";
import type { SlackClient } from "../slack/client";

const slackUrlVerificationSchema = z.object({
  type: z.literal("url_verification"),
  challenge: z.string().min(1),
});

const slackEventBodySchema = z
  .object({
    type: z.string().min(1),
  })
  .loose();

const slackEventCallbackSchema = z.object({
  type: z.literal("event_callback"),
  event_id: z.string().min(1),
  event: slackEventBodySchema,
});

export const slackEventEnvelopeSchema = z.discriminatedUnion("type", [
  slackUrlVerificationSchema,
  slackEventCallbackSchema,
]);

export const reactionAddedEventSchema = z.object({
  type: z.literal("reaction_added"),
  user: z.string().min(1),
  reaction: z.string().min(1),
  item: z.object({
    type: z.string().min(1),
    channel: z.string().min(1).optional(),
    ts: z.string().min(1).optional(),
  }),
});

type SlackEventCallbackPayload = z.infer<typeof slackEventCallbackSchema>;

export interface EventContext {
  readonly eventId: string;
  readonly event: SlackEventCallbackPayload["event"];
  readonly db: Database;
  readonly ai: Ai;
  readonly slack: SlackClient;
  readonly config: RuntimeConfig;
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
}

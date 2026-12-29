import { z } from "zod";
import type { RuntimeConfig } from "../config/env";
import type { Database } from "../db/client";
import type { AppLogger } from "../lib/logger";
import type { SlackClient } from "../slack/client";

export const slackSlashCommandSchema = z.object({
  command: z.string().min(1),
  text: z.string(),
  user_id: z.string().min(1),
  user_name: z.string(),
  channel_id: z.string().min(1),
  response_url: z.url(),
  trigger_id: z.string().optional(),
});

type SlackSlashCommandPayload = z.infer<typeof slackSlashCommandSchema>;

export interface CommandContext {
  readonly payload: SlackSlashCommandPayload;
  readonly db: Database;
  readonly ai: Ai;
  readonly slack: SlackClient;
  readonly config: RuntimeConfig;
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
  readonly waitUntil: (promise: Promise<unknown>) => void;
}

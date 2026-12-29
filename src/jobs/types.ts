import type { RuntimeConfig } from "../config/env";
import type { Database } from "../db/client";
import type { AppLogger } from "../lib/logger";
import type { SlackClient } from "../slack/client";

export type JobChannelKey = "gamepass" | "epic";

export interface JobContext {
  readonly db: Database;
  readonly slack: SlackClient;
  readonly config: RuntimeConfig;
  readonly logger: AppLogger;
  readonly channelId: string;
  readonly now: Temporal.Instant;
  readonly seed: boolean;
  readonly hasCompletedRun: boolean;
  readonly fetchFn: typeof fetch;
}

type JobMetricValue = string | number | boolean;
export type JobMetrics = Readonly<Record<string, JobMetricValue>>;

export interface JobResult {
  readonly itemsAnnounced: number;
  readonly summary: string;
  readonly metrics?: JobMetrics;
}

import { z } from "zod";
import type { AppLogger } from "../lib/logger";
import type { SlackCommandResponse, SlackMessagePayload } from "./blocks";

const slackApiResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  ts: z.string().optional(),
});

interface SlackPostResult {
  readonly ok: true;
  readonly ts?: string;
  readonly dryRun: boolean;
}

interface SlackClientOptions {
  readonly botToken: string;
  readonly iconEmoji: string;
  readonly dryRun: boolean;
  readonly fetchFn: typeof fetch;
  readonly logger: AppLogger;
}

export class SlackClient {
  private readonly botToken: string;
  private readonly iconEmoji: string;
  private readonly dryRun: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly logger: AppLogger;

  public constructor(options: SlackClientOptions) {
    this.botToken = options.botToken;
    this.iconEmoji = options.iconEmoji;
    this.dryRun = options.dryRun;
    this.fetchFn = options.fetchFn;
    this.logger = options.logger;
  }

  public async postMessage(payload: SlackMessagePayload): Promise<SlackPostResult> {
    const bodyPayload: SlackMessagePayload = {
      ...payload,
      icon_emoji: payload.icon_emoji ?? this.iconEmoji,
    };

    if (this.dryRun) {
      this.logger.info(
        {
          channel: bodyPayload.channel,
          text: bodyPayload.text,
          username: bodyPayload.username,
          iconEmoji: bodyPayload.icon_emoji,
          blockCount: bodyPayload.blocks ? bodyPayload.blocks.length : 0,
        },
        "slack.dry_run.post_message",
      );
      return { ok: true, dryRun: true };
    }

    const response = await this.fetchFn("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(bodyPayload),
    });

    if (!response.ok) {
      throw new Error(`Slack chat.postMessage HTTP ${response.status}`);
    }

    const data = slackApiResponseSchema.parse(await response.json());
    if (!data.ok) {
      throw new Error(`Slack chat.postMessage error: ${data.error ?? "unknown_error"}`);
    }

    if (data.ts !== undefined) {
      return { ok: true, ts: data.ts, dryRun: false };
    }

    return { ok: true, dryRun: false };
  }

  public async respondToUrl(responseUrl: string, payload: SlackCommandResponse): Promise<void> {
    if (this.dryRun) {
      this.logger.info(
        {
          responseUrl,
          text: payload.text,
          blockCount: payload.blocks ? payload.blocks.length : 0,
        },
        "slack.dry_run.response_url",
      );
      return;
    }

    const response = await this.fetchFn(responseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Slack response_url HTTP ${response.status}`);
    }
  }
}

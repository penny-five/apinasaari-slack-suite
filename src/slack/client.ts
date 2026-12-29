import { z } from "zod";
import { formatErrorMessage } from "../lib/error";
import type { AppLogger } from "../lib/logger";
import type { SlackCommandResponse, SlackMessagePayload } from "./blocks";
import { SlackApiError } from "./errors";

const slackApiResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  ts: z.string().optional(),
});

const slackEmojiListResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  emoji: z.record(z.string(), z.string()).optional(),
});

const slackConversationsOpenResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channel: z.object({ id: z.string().min(1) }).optional(),
});

const slackGetUploadUrlResponseSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  upload_url: z.url().optional(),
  file_id: z.string().min(1).optional(),
});

interface SlackPostResult {
  readonly ok: true;
  readonly ts?: string;
  readonly dryRun: boolean;
}

interface SlackFileUploadOptions {
  readonly channelId: string;
  readonly filename: string;
  readonly title: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly initialComment?: string;
}

interface CompleteUploadPayload {
  readonly files: readonly [{ readonly id: string; readonly title: string }];
  readonly channel_id: string;
  readonly initial_comment?: string;
}

interface SlackFileUploadResult {
  readonly ok: true;
  readonly fileId?: string;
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

    const raw = await this.postSlackJson("chat.postMessage", bodyPayload);
    const data = slackApiResponseSchema.parse(raw);
    if (!data.ok) {
      throw new SlackApiError("chat.postMessage", data.error ?? "unknown_error");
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
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      throw new Error(`Slack response_url HTTP ${response.status}`);
    }
  }

  public async safeRespondEphemeral(
    responseUrl: string,
    text: string,
    errorEvent: string,
  ): Promise<void> {
    try {
      await this.respondToUrl(responseUrl, {
        response_type: "ephemeral",
        text,
      });
    } catch (error) {
      this.logger.error({ errorMessage: formatErrorMessage(error) }, errorEvent);
    }
  }

  public async listCustomEmojis(): Promise<Readonly<Record<string, string>>> {
    const response = await this.fetchFn("https://slack.com/api/emoji.list", {
      method: "GET",
      headers: { Authorization: `Bearer ${this.botToken}` },
    });

    if (!response.ok) {
      throw new Error(`Slack emoji.list HTTP ${response.status}`);
    }

    const data = slackEmojiListResponseSchema.parse(await response.json());
    if (!data.ok) {
      throw new SlackApiError("emoji.list", data.error ?? "unknown_error");
    }

    return data.emoji ?? {};
  }

  public async openDirectMessage(userId: string): Promise<string> {
    if (this.dryRun) {
      this.logger.info({ userId }, "slack.dry_run.conversations_open");
      return "D_DRY_RUN";
    }

    const raw = await this.postSlackJson("conversations.open", { users: userId });
    const data = slackConversationsOpenResponseSchema.parse(raw);
    if (!data.ok || !data.channel) {
      throw new SlackApiError("conversations.open", data.error ?? "missing_channel");
    }

    return data.channel.id;
  }

  public async uploadFile(options: SlackFileUploadOptions): Promise<SlackFileUploadResult> {
    if (this.dryRun) {
      this.logger.info(
        {
          channelId: options.channelId,
          filename: options.filename,
          title: options.title,
          byteLength: options.bytes.byteLength,
        },
        "slack.dry_run.upload_file",
      );
      return { ok: true, dryRun: true };
    }

    const { uploadUrl, fileId } = await this.requestUploadUrl(
      options.filename,
      options.bytes.byteLength,
    );
    await this.uploadBinary(uploadUrl, options.bytes, options.contentType);
    await this.completeUpload(fileId, options);

    return { ok: true, fileId, dryRun: false };
  }

  private async postSlackJson(method: string, body: unknown): Promise<unknown> {
    const response = await this.fetchFn(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.botToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Slack ${method} HTTP ${response.status}`);
    }

    return response.json();
  }

  private async requestUploadUrl(
    filename: string,
    byteLength: number,
  ): Promise<{ readonly uploadUrl: string; readonly fileId: string }> {
    const formBody = new URLSearchParams({
      filename,
      length: String(byteLength),
    });

    const response = await this.fetchFn("https://slack.com/api/files.getUploadURLExternal", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.botToken}`,
        "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
      },
      body: formBody.toString(),
    });

    if (!response.ok) {
      throw new Error(`Slack files.getUploadURLExternal HTTP ${response.status}`);
    }

    const data = slackGetUploadUrlResponseSchema.parse(await response.json());
    if (!data.ok || !data.upload_url || !data.file_id) {
      throw new SlackApiError("files.getUploadURLExternal", data.error ?? "missing_upload_url");
    }

    return { uploadUrl: data.upload_url, fileId: data.file_id };
  }

  private async uploadBinary(
    uploadUrl: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    const response = await this.fetchFn(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: bytes,
    });

    if (!response.ok) {
      throw new Error(`Slack file binary upload HTTP ${response.status}`);
    }
  }

  private async completeUpload(fileId: string, options: SlackFileUploadOptions): Promise<void> {
    const payload: CompleteUploadPayload =
      options.initialComment !== undefined
        ? {
            files: [{ id: fileId, title: options.title }],
            channel_id: options.channelId,
            initial_comment: options.initialComment,
          }
        : {
            files: [{ id: fileId, title: options.title }],
            channel_id: options.channelId,
          };

    const raw = await this.postSlackJson("files.completeUploadExternal", payload);
    const data = slackApiResponseSchema.parse(raw);
    if (!data.ok) {
      throw new SlackApiError("files.completeUploadExternal", data.error ?? "unknown_error");
    }
  }
}

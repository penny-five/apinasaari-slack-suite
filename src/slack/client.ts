import { formatErrorMessage } from "../lib/error";
import type { AppLogger } from "../lib/logger";
import type {
  SlackCommandResponse,
  SlackMessagePayload,
  SlackMessageUpdatePayload,
} from "./blocks";
import { SlackApiError } from "./errors";
import { SlackFileDownloader } from "./file-downloader";
import { SlackFileUploader } from "./file-uploader";
import {
  type SlackDownloadedFile,
  type SlackEphemeralPayload,
  type SlackFetchedMessage,
  type SlackFileUploadOptions,
  type SlackFileUploadResult,
  type SlackMessageWithContext,
  type SlackPostResult,
  slackApiResponseSchema,
  slackConversationsHistoryResponseSchema,
  slackConversationsOpenResponseSchema,
  slackEmojiListResponseSchema,
  slackGetPermalinkResponseSchema,
} from "./schemas";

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
  private readonly fileDownloader: SlackFileDownloader;
  private readonly fileUploader: SlackFileUploader;

  public constructor(options: SlackClientOptions) {
    this.botToken = options.botToken;
    this.iconEmoji = options.iconEmoji;
    this.dryRun = options.dryRun;
    this.fetchFn = options.fetchFn;
    this.logger = options.logger;
    this.fileDownloader = new SlackFileDownloader({
      botToken: options.botToken,
      fetchFn: options.fetchFn,
    });
    this.fileUploader = new SlackFileUploader({
      botToken: options.botToken,
      fetchFn: options.fetchFn,
    });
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
          threadTs: bodyPayload.thread_ts,
          replyBroadcast: bodyPayload.reply_broadcast,
          text: bodyPayload.text,
          username: bodyPayload.username,
          iconEmoji: bodyPayload.icon_emoji,
          blockCount: bodyPayload.blocks ? bodyPayload.blocks.length : 0,
        },
        "slack.dry_run.post_message",
      );
      return { ok: true, dryRun: true };
    }

    const data = await this.postSlackOk("chat.postMessage", bodyPayload);
    return data.ts !== undefined
      ? { ok: true, ts: data.ts, dryRun: false }
      : { ok: true, dryRun: false };
  }

  public async updateMessage(payload: SlackMessageUpdatePayload): Promise<void> {
    if (this.dryRun) {
      this.logger.info(
        { channel: payload.channel, ts: payload.ts, text: payload.text },
        "slack.dry_run.update_message",
      );
      return;
    }

    await this.postSlackOk("chat.update", payload);
  }

  public async postEphemeral(payload: SlackEphemeralPayload): Promise<void> {
    if (this.dryRun) {
      this.logger.info(
        { channel: payload.channel, user: payload.user, text: payload.text },
        "slack.dry_run.post_ephemeral",
      );
      return;
    }

    await this.postSlackOk("chat.postEphemeral", payload);
  }

  public async fetchMessage(
    channelId: string,
    messageTs: string,
  ): Promise<SlackFetchedMessage | null> {
    const result = await this.fetchMessageWithContext(channelId, messageTs, 0);
    return result ? result.message : null;
  }

  public async fetchMessageWithContext(
    channelId: string,
    messageTs: string,
    contextLimit = 6,
  ): Promise<SlackMessageWithContext | null> {
    const safeLimit = Math.max(0, Math.min(contextLimit, 15));
    const params = new URLSearchParams({
      channel: channelId,
      latest: messageTs,
      inclusive: "true",
      limit: String(safeLimit + 1),
    });
    if (safeLimit === 0) {
      params.set("oldest", messageTs);
    }

    const raw = await this.getSlackJson(
      "conversations.history",
      `https://slack.com/api/conversations.history?${params.toString()}`,
    );
    const data = slackConversationsHistoryResponseSchema.parse(raw);
    if (!data.ok) {
      throw new SlackApiError("conversations.history", data.error ?? "unknown_error");
    }

    const messages = data.messages ?? [];
    const target = messages.find((message) => message.ts === messageTs);
    if (!target) {
      return null;
    }

    const contextMessages = messages
      .filter((message) => {
        const isEarlier = message.ts !== messageTs && Number(message.ts) < Number(messageTs);
        const isBot = message.bot_id !== undefined || message.subtype === "bot_message";
        const hasText = (message.text?.trim().length ?? 0) > 0;
        return isEarlier && !isBot && hasText;
      })
      .sort((a, b) => Number(a.ts) - Number(b.ts));

    return { message: target, contextMessages };
  }

  public async getPermalink(channelId: string, messageTs: string): Promise<string | null> {
    const params = new URLSearchParams({ channel: channelId, message_ts: messageTs });
    try {
      const raw = await this.getSlackJson(
        "chat.getPermalink",
        `https://slack.com/api/chat.getPermalink?${params.toString()}`,
      );
      const parsed = slackGetPermalinkResponseSchema.safeParse(raw);
      return parsed.success && parsed.data.ok && parsed.data.permalink
        ? parsed.data.permalink
        : null;
    } catch {
      return null;
    }
  }

  public async downloadPrivateFile(url: string, maxBytes: number): Promise<SlackDownloadedFile> {
    return this.fileDownloader.download(url, maxBytes);
  }

  public async respondToUrl(responseUrl: string, payload: SlackCommandResponse): Promise<void> {
    if (this.dryRun) {
      this.logger.info(
        { responseUrl, text: payload.text, blockCount: payload.blocks?.length ?? 0 },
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
      await this.respondToUrl(responseUrl, { response_type: "ephemeral", text });
    } catch (error) {
      this.logger.error({ errorMessage: formatErrorMessage(error) }, errorEvent);
    }
  }

  public async listCustomEmojis(): Promise<Readonly<Record<string, string>>> {
    const raw = await this.getSlackJson("emoji.list", "https://slack.com/api/emoji.list");
    const data = slackEmojiListResponseSchema.parse(raw);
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

    const fileId = await this.fileUploader.upload(options);
    return { ok: true, fileId, dryRun: false };
  }

  private async getSlackJson(method: string, url: string): Promise<unknown> {
    const response = await this.fetchFn(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${this.botToken}` },
    });
    if (!response.ok) {
      throw new Error(`Slack ${method} HTTP ${response.status}`);
    }
    return response.json();
  }

  private async postSlackOk(
    method: string,
    body: unknown,
  ): Promise<{ readonly ok: boolean; readonly ts?: string | undefined }> {
    const raw = await this.postSlackJson(method, body);
    const data = slackApiResponseSchema.parse(raw);
    if (!data.ok) {
      throw new SlackApiError(method, data.error ?? "unknown_error");
    }
    return data;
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
}

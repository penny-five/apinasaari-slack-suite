import { formatErrorMessage } from "../../lib/error";
import { nowInstant } from "../../lib/time";
import type { SlackFetchedFile, SlackFetchedMessage } from "../../slack/schemas";
import { BaseEventHandler } from "../base-handler";
import { type EventContext, reactionAddedEventSchema } from "../types";
import { type MessageAnalysisImage, MessageAnalyzer } from "./analyzer";
import { MessageAnalysisFormatter } from "./formatter";
import { MessageAnalysisStore } from "./store";

const MAX_IMAGES_PER_MESSAGE = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const AI_ANALYSIS_TIMEOUT_MS = 25_000;
const SUPPORTED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

interface MessageAnalysisHandlerDeps {
  readonly analyzer?: MessageAnalyzer;
  readonly formatter?: MessageAnalysisFormatter;
}

export class MessageAnalysisEventHandler extends BaseEventHandler {
  public readonly eventType = "reaction_added";

  private readonly analyzer: MessageAnalyzer;
  private readonly formatter: MessageAnalysisFormatter;

  public constructor(deps: MessageAnalysisHandlerDeps = {}) {
    super();
    this.analyzer = deps.analyzer ?? new MessageAnalyzer();
    this.formatter = deps.formatter ?? new MessageAnalysisFormatter();
  }

  public async handle(ctx: EventContext): Promise<void> {
    const parsed = reactionAddedEventSchema.safeParse(ctx.event);
    if (!parsed.success) {
      return;
    }

    const event = parsed.data;
    if (event.item.type !== "message" || !event.item.channel || !event.item.ts) {
      return;
    }
    if (event.reaction !== ctx.config.messageAnalysisEmoji) {
      return;
    }

    const channelId = event.item.channel;
    const messageTs = event.item.ts;
    const message = await this.safeFetchMessage(ctx, channelId, messageTs);
    if (!message) {
      return;
    }
    if (this.isBotMessage(message)) {
      ctx.logger.debug({ channelId, messageTs }, "message_analysis.bot_message_ignored");
      return;
    }

    const normalizedText = this.extractMessageText(message);
    const imageUrls = this.extractImageUrls(message);
    if (normalizedText === undefined && imageUrls.length === 0) {
      return;
    }

    const store = new MessageAnalysisStore(ctx.db);
    const claimed = await store.tryClaim({
      channelId,
      messageTs,
      triggerUserId: event.user,
      triggerReaction: event.reaction,
      createdAt: nowInstant().toString(),
    });
    if (!claimed) {
      ctx.logger.debug({ channelId, messageTs }, "message_analysis.duplicate_ignored");
      return;
    }

    await this.processClaimedMessage({
      ctx,
      store,
      channelId,
      messageTs,
      threadTs: message.thread_ts ?? messageTs,
      requestedByUserId: event.user,
      text: normalizedText,
      imageUrls,
    });
  }

  private async safeFetchMessage(
    ctx: EventContext,
    channelId: string,
    messageTs: string,
  ): Promise<SlackFetchedMessage | null> {
    try {
      return await ctx.slack.fetchMessage(channelId, messageTs);
    } catch (error) {
      ctx.logger.error(
        { channelId, messageTs, errorMessage: formatErrorMessage(error) },
        "message_analysis.fetch_message_failed",
      );
      return null;
    }
  }

  private isBotMessage(message: SlackFetchedMessage): boolean {
    return message.bot_id !== undefined || message.subtype === "bot_message";
  }

  private extractMessageText(message: SlackFetchedMessage): string | undefined {
    const trimmed = message.text?.trim();
    if (!trimmed || trimmed.length === 0) {
      return undefined;
    }
    return trimmed;
  }

  private extractImageUrls(message: SlackFetchedMessage): string[] {
    if (!message.files || message.files.length === 0) {
      return [];
    }

    const urls: string[] = [];
    for (const file of message.files) {
      if (urls.length >= MAX_IMAGES_PER_MESSAGE) {
        break;
      }
      const url = this.selectImageUrl(file);
      if (url !== null) {
        urls.push(url);
      }
    }
    return urls;
  }

  private selectImageUrl(file: SlackFetchedFile): string | null {
    const mimeType = file.mimetype?.toLowerCase();
    if (!mimeType || !SUPPORTED_IMAGE_MIME_TYPES.has(mimeType)) {
      return null;
    }

    return (
      file.thumb_720 ??
      file.thumb_960 ??
      file.thumb_1024 ??
      file.url_private_download ??
      file.url_private ??
      null
    );
  }

  private async processClaimedMessage(params: {
    readonly ctx: EventContext;
    readonly store: MessageAnalysisStore;
    readonly channelId: string;
    readonly messageTs: string;
    readonly threadTs: string;
    readonly requestedByUserId: string;
    readonly text: string | undefined;
    readonly imageUrls: readonly string[];
  }): Promise<void> {
    const { ctx, store, channelId, messageTs, threadTs, requestedByUserId, text, imageUrls } =
      params;

    try {
      const images: MessageAnalysisImage[] = [];
      for (const imageUrl of imageUrls) {
        const downloaded = await ctx.slack.downloadPrivateFile(imageUrl, MAX_IMAGE_BYTES);
        if (SUPPORTED_IMAGE_MIME_TYPES.has(downloaded.mimeType)) {
          images.push(downloaded);
        }
      }

      if (text === undefined && images.length === 0) {
        await store.releaseClaim(channelId, messageTs);
        return;
      }

      const result = await this.runWithTimeout(
        this.analyzer.analyze(ctx.ai, {
          ...(text !== undefined ? { text } : {}),
          images,
        }),
        AI_ANALYSIS_TIMEOUT_MS,
      );

      const formatted = this.formatter.format({
        result,
        requestedByUserId,
      });

      await ctx.slack.postMessage({
        channel: channelId,
        thread_ts: threadTs,
        reply_broadcast: true,
        text: formatted.text,
        blocks: formatted.blocks,
      });

      await store.markCompleted(channelId, messageTs, nowInstant().toString());
    } catch (error) {
      ctx.logger.error(
        { channelId, messageTs, errorMessage: formatErrorMessage(error) },
        "message_analysis.failed",
      );
      await this.safeReleaseAndNotify(ctx, store, channelId, messageTs, requestedByUserId);
    }
  }

  private async runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(`Message analysis timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }

  private async safeReleaseAndNotify(
    ctx: EventContext,
    store: MessageAnalysisStore,
    channelId: string,
    messageTs: string,
    userId: string,
  ): Promise<void> {
    try {
      await store.releaseClaim(channelId, messageTs);
    } catch (releaseError) {
      ctx.logger.error(
        { channelId, messageTs, errorMessage: formatErrorMessage(releaseError) },
        "message_analysis.release_claim_failed",
      );
    }

    try {
      await ctx.slack.postEphemeral({
        channel: channelId,
        user: userId,
        text: "Viestin analysointi epäonnistui. Yritä hetken päästä uudelleen.",
      });
    } catch (notifyError) {
      ctx.logger.error(
        { channelId, userId, errorMessage: formatErrorMessage(notifyError) },
        "message_analysis.ephemeral_error_failed",
      );
    }
  }
}

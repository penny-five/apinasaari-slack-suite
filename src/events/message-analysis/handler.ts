import { formatErrorMessage } from "../../lib/error";
import { nowInstant } from "../../lib/time";
import type {
  SlackFetchedFile,
  SlackFetchedMessage,
  SlackMessageWithContext,
} from "../../slack/schemas";
import { BaseEventHandler } from "../base-handler";
import { type EventContext, reactionAddedEventSchema } from "../types";
import { MessageAnalysisFormatter } from "./formatter";
import { MessageAnalysisPipeline } from "./pipeline";
import { MessageAnalysisStore } from "./store";
import type { MessageAnalysisImage } from "./triage";

const MAX_IMAGES_PER_MESSAGE = 3;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const CONTEXT_MESSAGE_LIMIT = 6;
const SUPPORTED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

interface MessageAnalysisHandlerDeps {
  readonly pipeline?: MessageAnalysisPipeline;
  readonly formatter?: MessageAnalysisFormatter;
}

export class MessageAnalysisEventHandler extends BaseEventHandler {
  public readonly eventType = "reaction_added";

  private readonly pipeline: MessageAnalysisPipeline;
  private readonly formatter: MessageAnalysisFormatter;

  public constructor(deps: MessageAnalysisHandlerDeps = {}) {
    super();
    this.pipeline = deps.pipeline ?? new MessageAnalysisPipeline();
    this.formatter = deps.formatter ?? new MessageAnalysisFormatter();
  }

  public async handle(ctx: EventContext): Promise<void> {
    const target = this.parseTriggerEvent(ctx);
    if (!target) {
      return;
    }

    const fetched = await this.safeFetchMessageWithContext(ctx, target.channelId, target.messageTs);
    if (!fetched || this.isBotMessage(fetched.message)) {
      return;
    }

    const normalizedText = this.extractMessageText(fetched.message);
    const imageUrls = this.extractImageUrls(fetched.message);
    if (normalizedText === undefined && imageUrls.length === 0) {
      return;
    }

    const store = new MessageAnalysisStore(ctx.db);
    const claimed = await store.tryClaim({
      channelId: target.channelId,
      messageTs: target.messageTs,
      triggerUserId: target.userId,
      triggerReaction: target.reaction,
      createdAt: nowInstant().toString(),
    });
    if (!claimed) {
      ctx.logger.debug(
        { channelId: target.channelId, messageTs: target.messageTs },
        "message_analysis.duplicate_ignored",
      );
      return;
    }

    await this.processClaimedMessage({
      ctx,
      store,
      channelId: target.channelId,
      messageTs: target.messageTs,
      requestedByUserId: target.userId,
      text: normalizedText,
      imageUrls,
      contextLines: MessageAnalysisPipeline.formatContextLines(fetched.contextMessages),
    });
  }

  private parseTriggerEvent(ctx: EventContext): {
    readonly channelId: string;
    readonly messageTs: string;
    readonly userId: string;
    readonly reaction: string;
  } | null {
    const parsed = reactionAddedEventSchema.safeParse(ctx.event);
    if (!parsed.success) {
      return null;
    }

    const event = parsed.data;
    if (event.item.type !== "message" || !event.item.channel || !event.item.ts) {
      return null;
    }
    if (event.reaction !== ctx.config.messageAnalysisEmoji) {
      return null;
    }

    return {
      channelId: event.item.channel,
      messageTs: event.item.ts,
      userId: event.user,
      reaction: event.reaction,
    };
  }

  private async safeFetchMessageWithContext(
    ctx: EventContext,
    channelId: string,
    messageTs: string,
  ): Promise<SlackMessageWithContext | null> {
    try {
      return await ctx.slack.fetchMessageWithContext(channelId, messageTs, CONTEXT_MESSAGE_LIMIT);
    } catch (error) {
      ctx.logger.error(
        { channelId, messageTs, errorMessage: formatErrorMessage(error) },
        "message_analysis.fetch_message_failed",
      );
      return null;
    }
  }

  private async safeGetPermalink(
    ctx: EventContext,
    channelId: string,
    messageTs: string,
  ): Promise<string | null> {
    try {
      return await ctx.slack.getPermalink(channelId, messageTs);
    } catch (error) {
      ctx.logger.warn(
        { channelId, messageTs, errorMessage: formatErrorMessage(error) },
        "message_analysis.permalink_failed",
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
    readonly requestedByUserId: string;
    readonly text: string | undefined;
    readonly imageUrls: readonly string[];
    readonly contextLines: readonly string[];
  }): Promise<void> {
    const { ctx, store, channelId, messageTs, requestedByUserId, text, imageUrls, contextLines } =
      params;

    try {
      const images = await this.downloadSupportedImages(ctx, imageUrls);
      if (text === undefined && images.length === 0) {
        await store.releaseClaim(channelId, messageTs);
        return;
      }

      const { categories, factCheck } = await this.pipeline.run({
        ai: ctx.ai,
        fetchFn: ctx.fetchFn,
        logger: ctx.logger,
        text,
        images,
        contextLines,
      });

      const originalPermalink = await this.safeGetPermalink(ctx, channelId, messageTs);
      const formatted = this.formatter.format({
        categories,
        factCheck,
        requestedByUserId,
        originalPermalink,
      });

      await ctx.slack.postMessage({
        channel: channelId,
        text: formatted.text,
        blocks: formatted.blocks,
        unfurl_links: false,
        unfurl_media: false,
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

  private async downloadSupportedImages(
    ctx: EventContext,
    imageUrls: readonly string[],
  ): Promise<MessageAnalysisImage[]> {
    const images: MessageAnalysisImage[] = [];
    for (const imageUrl of imageUrls) {
      const downloaded = await ctx.slack.downloadPrivateFile(imageUrl, MAX_IMAGE_BYTES);
      if (SUPPORTED_IMAGE_MIME_TYPES.has(downloaded.mimeType)) {
        images.push(downloaded);
      }
    }
    return images;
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

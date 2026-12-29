import { formatErrorMessage } from "../../lib/error";
import { SlackApiError } from "../../slack/errors";
import type { CommandContext } from "../types";
import type { EmojiAnimationEffect } from "./effects";
import { EmojiResolver } from "./emoji-resolver";
import { EmojiAnimationUserError } from "./errors";
import { ImageDecoder } from "./image-decoder";

const CHANNEL_FALLBACK_ERRORS = new Set(["not_in_channel", "channel_not_found"]);

export class EmojiAnimationService {
  private readonly decoder: ImageDecoder;

  public constructor() {
    this.decoder = new ImageDecoder();
  }

  public async execute(
    ctx: CommandContext,
    effect: EmojiAnimationEffect,
    emojiName: string,
  ): Promise<void> {
    try {
      const emojiMap = await ctx.slack.listCustomEmojis();
      const resolved = EmojiResolver.resolveUrl(emojiName, emojiMap);
      const resolver = new EmojiResolver(ctx.fetchFn);
      const sourceBytes = await resolver.fetchImageBytes(resolved.url);
      const rgbaImage = await this.decoder.decode(sourceBytes);
      const gifBytes = effect.generator.generate(rgbaImage);

      await this.deliverGif(ctx, effect, emojiName, gifBytes);
    } catch (error) {
      await this.reportFailure(ctx, effect, emojiName, error);
    }
  }

  private isChannelFallbackError(error: unknown): boolean {
    return error instanceof SlackApiError && CHANNEL_FALLBACK_ERRORS.has(error.errorCode);
  }

  private async deliverGif(
    ctx: CommandContext,
    effect: EmojiAnimationEffect,
    emojiName: string,
    gifBytes: Uint8Array,
  ): Promise<void> {
    const filename = `${emojiName}_${effect.filenameSuffix}.gif`;
    const title = `${effect.titleAdjective} ${emojiName}`;
    const versionText = `${effect.titleAdjective} versio emojista \`:${emojiName}:\``;
    const downloadHint = "Voit ladata GIF-tiedoston ja lisätä sen emojiksi.";

    try {
      await ctx.slack.uploadFile({
        channelId: ctx.payload.channel_id,
        filename,
        title,
        contentType: "image/gif",
        bytes: gifBytes,
        initialComment: `${versionText} (<@${ctx.payload.user_id}>). ${downloadHint}`,
      });
    } catch (error) {
      if (!this.isChannelFallbackError(error)) {
        throw error;
      }

      const dmChannelId = await ctx.slack.openDirectMessage(ctx.payload.user_id);
      await ctx.slack.uploadFile({
        channelId: dmChannelId,
        filename,
        title,
        contentType: "image/gif",
        bytes: gifBytes,
        initialComment: `${versionText}. ${downloadHint}`,
      });

      await ctx.slack.respondToUrl(ctx.payload.response_url, {
        response_type: "ephemeral",
        text: `Botti ei ole tällä kanavalla, joten ${effect.adjective} GIF emojista \`:${emojiName}:\` lähetettiin sinulle yksityisviestillä. Kutsu botti kanavalle komennolla \`/invite @SI-daddari\`, jos haluat tiedostot suoraan tälle kanavalle.`,
      });
    }
  }

  private async reportFailure(
    ctx: CommandContext,
    effect: EmojiAnimationEffect,
    emojiName: string,
    error: unknown,
  ): Promise<void> {
    if (error instanceof EmojiAnimationUserError) {
      ctx.logger.info(
        { effect: effect.subcommand, emojiName, reason: error.message },
        "emoji_animation.user_error",
      );
      await this.safeRespondEphemeral(ctx, error.message);
      return;
    }

    ctx.logger.error(
      { effect: effect.subcommand, emojiName, err: error },
      "emoji_animation.failed",
    );
    let detail = "";
    if (error instanceof SlackApiError) {
      detail = ` (${error.errorCode})`;
    }
    await this.safeRespondEphemeral(
      ctx,
      `${effect.failureSubject} emojille \`:${emojiName}:\` epäonnistui${detail}. Yritä hetken päästä uudelleen.`,
    );
  }

  private async safeRespondEphemeral(ctx: CommandContext, text: string): Promise<void> {
    try {
      await ctx.slack.respondToUrl(ctx.payload.response_url, {
        response_type: "ephemeral",
        text,
      });
    } catch (responseError) {
      ctx.logger.error(
        { errorMessage: formatErrorMessage(responseError) },
        "emoji_animation.response_url_failed",
      );
    }
  }
}

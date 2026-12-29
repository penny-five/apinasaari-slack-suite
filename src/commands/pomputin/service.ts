import { formatErrorMessage } from "../../lib/error";
import { SlackApiError } from "../../slack/errors";
import type { CommandContext } from "../types";
import { BounceGenerator } from "./bounce-generator";
import { EmojiResolver } from "./emoji-resolver";
import { PomputinUserError } from "./errors";
import { ImageDecoder } from "./image-decoder";

const CHANNEL_FALLBACK_ERRORS = new Set(["not_in_channel", "channel_not_found"]);

const isChannelFallbackError = (error: unknown): boolean => {
  return error instanceof SlackApiError && CHANNEL_FALLBACK_ERRORS.has(error.errorCode);
};

export class PomputinService {
  private readonly decoder: ImageDecoder;
  private readonly generator: BounceGenerator;

  public constructor() {
    this.decoder = new ImageDecoder();
    this.generator = new BounceGenerator();
  }

  public async execute(ctx: CommandContext, emojiName: string): Promise<void> {
    try {
      const emojiMap = await ctx.slack.listCustomEmojis();
      const resolved = EmojiResolver.resolveUrl(emojiName, emojiMap);
      const resolver = new EmojiResolver(ctx.fetchFn);
      const sourceBytes = await resolver.fetchImageBytes(resolved.url);
      const rgbaImage = await this.decoder.decode(sourceBytes);
      const gifBytes = this.generator.generate(rgbaImage);

      await PomputinService.deliverGif(ctx, emojiName, gifBytes);
    } catch (error) {
      await PomputinService.reportFailure(ctx, emojiName, error);
    }
  }

  private static async deliverGif(
    ctx: CommandContext,
    emojiName: string,
    gifBytes: Uint8Array,
  ): Promise<void> {
    const filename = `${emojiName}_pomppu.gif`;
    const title = `Pomppiva ${emojiName}`;
    const initialComment = `Pomppiva versio emojista \`:${emojiName}:\` (<@${ctx.payload.user_id}>). Voit ladata GIF-tiedoston ja lisätä sen emojiksi.`;

    try {
      await ctx.slack.uploadFile({
        channelId: ctx.payload.channel_id,
        filename,
        title,
        contentType: "image/gif",
        bytes: gifBytes,
        initialComment,
      });
    } catch (error) {
      if (!isChannelFallbackError(error)) {
        throw error;
      }

      const dmChannelId = await ctx.slack.openDirectMessage(ctx.payload.user_id);
      await ctx.slack.uploadFile({
        channelId: dmChannelId,
        filename,
        title,
        contentType: "image/gif",
        bytes: gifBytes,
        initialComment: `Pomppiva versio emojista \`:${emojiName}:\`. Voit ladata GIF-tiedoston ja lisätä sen emojiksi.`,
      });

      await ctx.slack.respondToUrl(ctx.payload.response_url, {
        response_type: "ephemeral",
        text: `Botti ei ole tällä kanavalla, joten pomppiva GIF emojista \`:${emojiName}:\` lähetettiin sinulle yksityisviestillä. Kutsu botti kanavalle komennolla \`/invite @SI-daddari\`, jos haluat tiedostot suoraan tälle kanavalle.`,
      });
    }
  }

  private static async reportFailure(
    ctx: CommandContext,
    emojiName: string,
    error: unknown,
  ): Promise<void> {
    if (error instanceof PomputinUserError) {
      ctx.logger.info({ emojiName, reason: error.message }, "pomputin.user_error");
      await PomputinService.safeRespondEphemeral(ctx, error.message);
      return;
    }

    ctx.logger.error({ emojiName, err: error }, "pomputin.failed");
    const detail = error instanceof SlackApiError ? ` (${error.errorCode})` : "";
    await PomputinService.safeRespondEphemeral(
      ctx,
      `Pomputuksen luonti emojille \`:${emojiName}:\` epäonnistui${detail}. Yritä hetken päästä uudelleen.`,
    );
  }

  private static async safeRespondEphemeral(ctx: CommandContext, text: string): Promise<void> {
    try {
      await ctx.slack.respondToUrl(ctx.payload.response_url, {
        response_type: "ephemeral",
        text,
      });
    } catch (responseError) {
      ctx.logger.error(
        { errorMessage: formatErrorMessage(responseError) },
        "pomputin.response_url_failed",
      );
    }
  }
}

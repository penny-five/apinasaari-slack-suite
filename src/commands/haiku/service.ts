import { escapeSlackMrkdwn } from "../../lib/text";
import { metaContextBlock, sectionBlock } from "../../slack/blocks";
import type { CommandContext } from "../types";
import { HaikuGenerator } from "./generator";

export class HaikuService {
  private readonly generator: HaikuGenerator;

  public constructor(generator?: HaikuGenerator) {
    this.generator = generator ?? new HaikuGenerator();
  }

  public async execute(ctx: CommandContext, subject: string): Promise<void> {
    try {
      const haiku = await this.generator.generate(ctx.ai, subject);
      await this.deliverHaiku(ctx, subject, haiku);
    } catch (error) {
      ctx.logger.error({ subject, err: error }, "haiku.failed");
      await ctx.slack.safeRespondEphemeral(
        ctx.payload.response_url,
        "Haikun luonti epäonnistui. Yritä hetken päästä uudelleen.",
        "haiku.response_url_failed",
      );
    }
  }

  private async deliverHaiku(ctx: CommandContext, subject: string, haiku: string): Promise<void> {
    const escapedSubject = escapeSlackMrkdwn(subject);
    const quotedHaiku = haiku
      .split("\n")
      .map((line) => `> ${escapeSlackMrkdwn(line)}`)
      .join("\n");

    await ctx.slack.respondToUrl(ctx.payload.response_url, {
      response_type: "in_channel",
      text: `Haiku aiheesta "${subject}":\n${haiku}`,
      blocks: [
        sectionBlock(quotedHaiku),
        metaContextBlock([`Aihe: ${escapedSubject}`, `Pyytäjä: <@${ctx.payload.user_id}>`]),
      ],
    });
  }
}

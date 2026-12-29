import { nowInstant } from "../../lib/time";
import { SlackApiError } from "../../slack/errors";
import type { CommandContext } from "../types";
import type { ParsedPollInput } from "./parser";
import { PollRenderer } from "./renderer";
import { PollStore } from "./store";

const CHANNEL_ACCESS_ERRORS = new Set(["not_in_channel", "channel_not_found"]);

export class PollService {
  private readonly renderer: PollRenderer;

  public constructor() {
    this.renderer = new PollRenderer();
  }

  public async createAndPost(ctx: CommandContext, input: ParsedPollInput): Promise<void> {
    const store = new PollStore(ctx.db);
    const pollId = crypto.randomUUID();
    const createdAt = nowInstant().toString();

    try {
      const poll = await store.createPoll({
        id: pollId,
        channelId: ctx.payload.channel_id,
        creatorUserId: ctx.payload.user_id,
        question: input.question,
        options: input.options,
        allowMultiple: input.allowMultiple,
        isAnonymous: input.isAnonymous,
        createdAt,
      });

      const rendered = this.renderer.render({ poll, votes: [] });
      const postResult = await ctx.slack.postMessage({
        channel: ctx.payload.channel_id,
        text: rendered.text,
        blocks: rendered.blocks,
      });

      if (postResult.ts !== undefined) {
        await store.attachMessage(pollId, ctx.payload.channel_id, postResult.ts);
      }
    } catch (error) {
      await this.reportCreateFailure(ctx, error);
    }
  }

  private async reportCreateFailure(ctx: CommandContext, error: unknown): Promise<void> {
    if (error instanceof SlackApiError && CHANNEL_ACCESS_ERRORS.has(error.errorCode)) {
      const botHandle = ctx.config.appEnv === "dev" ? "@SI-daddari (Dev)" : "@SI-daddari";
      await ctx.slack.safeRespondEphemeral(
        ctx.payload.response_url,
        `Botti ei ole tällä kanavalla, joten äänestystä ei voitu julkaista. Kutsu botti kanavalle komennolla \`/invite ${botHandle}\`.`,
        "poll.create_channel_error_response_failed",
      );
      return;
    }

    ctx.logger.error({ err: error }, "poll.create_failed");
    await ctx.slack.safeRespondEphemeral(
      ctx.payload.response_url,
      "Äänestyksen luonti epäonnistui. Yritä hetken päästä uudelleen.",
      "poll.create_error_response_failed",
    );
  }
}

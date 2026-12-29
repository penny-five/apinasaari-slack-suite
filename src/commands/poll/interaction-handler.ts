import { z } from "zod";
import type { Database } from "../../db/client";
import { formatErrorMessage } from "../../lib/error";
import type { AppLogger } from "../../lib/logger";
import { nowInstant } from "../../lib/time";
import type { SlackClient } from "../../slack/client";
import { PollRenderer } from "./renderer";
import { PollStore, type PollWithVotes } from "./store";

const blockActionsInteractionSchema = z.object({
  type: z.literal("block_actions"),
  user: z.object({ id: z.string().min(1) }),
  channel: z.object({ id: z.string().min(1) }).optional(),
  message: z.object({ ts: z.string().min(1) }).optional(),
  actions: z
    .array(
      z.object({
        action_id: z.string().min(1),
        value: z.string().optional(),
      }),
    )
    .min(1),
});

interface PollInteractionContext {
  readonly db: Database;
  readonly slack: SlackClient;
  readonly logger: AppLogger;
}

type ParsedPollAction =
  | { readonly kind: "vote"; readonly pollId: string; readonly optionIndex: number }
  | { readonly kind: "close"; readonly pollId: string };

export class PollInteractionHandler {
  private readonly renderer: PollRenderer;

  public constructor() {
    this.renderer = new PollRenderer();
  }

  public async handle(ctx: PollInteractionContext, payload: unknown): Promise<boolean> {
    const parsed = blockActionsInteractionSchema.safeParse(payload);
    const firstAction = parsed.success ? parsed.data.actions[0] : undefined;
    const pollAction = firstAction ? this.parseActionId(firstAction.action_id) : null;
    if (!parsed.success || pollAction === null) {
      return false;
    }

    const userId = parsed.data.user.id;
    const channelId = parsed.data.channel?.id;
    const messageTs = parsed.data.message?.ts;

    try {
      await this.executeAction(ctx, pollAction, userId, channelId, messageTs);
    } catch (error) {
      ctx.logger.error(
        {
          pollId: pollAction.pollId,
          action: pollAction.kind,
          errorMessage: formatErrorMessage(error),
        },
        "poll.interaction_failed",
      );
      if (channelId) {
        await this.safePostEphemeral(
          ctx,
          channelId,
          userId,
          "Äänestyksen päivittäminen epäonnistui. Yritä hetken päästä uudelleen.",
        );
      }
    }

    return true;
  }

  private async executeAction(
    ctx: PollInteractionContext,
    action: ParsedPollAction,
    userId: string,
    fallbackChannelId: string | undefined,
    fallbackMessageTs: string | undefined,
  ): Promise<void> {
    const store = new PollStore(ctx.db);
    const current = await store.getPollWithVotes(action.pollId);
    if (!current) {
      if (fallbackChannelId) {
        await this.safePostEphemeral(ctx, fallbackChannelId, userId, "Äänestystä ei löytynyt.");
      }
      return;
    }

    const targetChannel = fallbackChannelId ?? current.poll.channelId;
    const changed =
      action.kind === "vote"
        ? await this.applyVote(ctx, store, current, userId, action.optionIndex, targetChannel)
        : await this.applyClose(ctx, store, current, userId, targetChannel);

    if (changed) {
      await this.refreshPollMessage(ctx, store, action.pollId, targetChannel, fallbackMessageTs);
    }
  }

  private async applyVote(
    ctx: PollInteractionContext,
    store: PollStore,
    current: PollWithVotes,
    userId: string,
    optionIndex: number,
    channelId: string,
  ): Promise<boolean> {
    if (current.poll.isClosed) {
      await this.safePostEphemeral(ctx, channelId, userId, "Tämä äänestys on jo suljettu.");
      return false;
    }
    if (optionIndex >= current.poll.options.length) {
      return false;
    }

    await store.toggleVote({
      poll: current.poll,
      userId,
      optionIndex,
      votedAt: nowInstant().toString(),
    });
    return true;
  }

  private async applyClose(
    ctx: PollInteractionContext,
    store: PollStore,
    current: PollWithVotes,
    userId: string,
    channelId: string,
  ): Promise<boolean> {
    if (current.poll.isClosed) {
      return false;
    }
    if (current.poll.creatorUserId !== userId) {
      await this.safePostEphemeral(
        ctx,
        channelId,
        userId,
        "Vain äänestyksen luoja voi sulkea äänestyksen.",
      );
      return false;
    }

    await store.closePoll(current.poll.id, nowInstant().toString());
    return true;
  }

  private parseActionId(actionId: string): ParsedPollAction | null {
    if (actionId.startsWith(PollRenderer.VOTE_ACTION_PREFIX)) {
      const rest = actionId.slice(PollRenderer.VOTE_ACTION_PREFIX.length);
      const separator = rest.lastIndexOf(":");
      if (separator <= 0) {
        return null;
      }
      const pollId = rest.slice(0, separator);
      const optionIndex = Number(rest.slice(separator + 1));
      if (!Number.isInteger(optionIndex) || optionIndex < 0) {
        return null;
      }
      return { kind: "vote", pollId, optionIndex };
    }

    if (actionId.startsWith(PollRenderer.CLOSE_ACTION_PREFIX)) {
      const pollId = actionId.slice(PollRenderer.CLOSE_ACTION_PREFIX.length);
      return pollId.length > 0 ? { kind: "close", pollId } : null;
    }

    return null;
  }

  private async refreshPollMessage(
    ctx: PollInteractionContext,
    store: PollStore,
    pollId: string,
    channel: string,
    fallbackMessageTs: string | undefined,
  ): Promise<void> {
    const updated = await store.getPollWithVotes(pollId);
    const ts = updated?.poll.messageTs ?? fallbackMessageTs;
    if (!updated || !ts) {
      return;
    }

    const rendered = this.renderer.render(updated);
    await ctx.slack.updateMessage({
      channel,
      ts,
      text: rendered.text,
      blocks: rendered.blocks,
    });
  }

  private async safePostEphemeral(
    ctx: PollInteractionContext,
    channel: string,
    user: string,
    text: string,
  ): Promise<void> {
    try {
      await ctx.slack.postEphemeral({ channel, user, text });
    } catch (error) {
      ctx.logger.warn(
        { channel, user, errorMessage: formatErrorMessage(error) },
        "poll.ephemeral_failed",
      );
    }
  }
}

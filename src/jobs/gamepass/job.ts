import { chunkArray } from "../../lib/array";
import { BaseScheduledJob } from "../base-job";
import type { JobSchedule } from "../schedule";
import type { JobChannelKey, JobContext, JobResult } from "../types";
import { GamepassClient } from "./client";
import { GamepassMessageFormatter } from "./formatter";
import { gamepassSeenGames } from "./schema";

const D1_SEED_BATCH_SIZE = 20;

export class GamepassJob extends BaseScheduledJob {
  public override readonly id = "gamepass";
  public override readonly description =
    "Checks for newly added Xbox PC Game Pass titles and announces them in Slack";
  public override readonly channel: JobChannelKey = "gamepass";
  public override readonly schedule: JobSchedule = {
    kind: "daily",
    hours: [9, 15, 21],
  };

  public override async run(ctx: JobContext): Promise<JobResult> {
    const client = new GamepassClient(ctx.fetchFn);
    const recentIds = await client.fetchRecentPcProductIds(ctx.config.storeRegion);

    if (recentIds.length === 0) {
      return {
        itemsAnnounced: 0,
        summary: "No PC Game Pass titles returned by catalog",
        metrics: { recentCount: 0, unseenCount: 0 },
      };
    }

    const existingRows = await ctx.db
      .select({ productId: gamepassSeenGames.productId })
      .from(gamepassSeenGames);
    const seenIds = new Set(existingRows.map((row) => row.productId));
    const unseenIds = recentIds.filter((id) => !seenIds.has(id));
    const nowIso = ctx.now.toString();

    const isColdStart = !ctx.seed && !ctx.hasCompletedRun && existingRows.length === 0;
    if (ctx.seed || isColdStart) {
      return this.seedGames(ctx, client, recentIds.length, unseenIds, nowIso, isColdStart);
    }

    if (unseenIds.length === 0) {
      return {
        itemsAnnounced: 0,
        summary: "No new PC Game Pass titles",
        metrics: { recentCount: recentIds.length, unseenCount: 0 },
      };
    }

    const newGames = await client.fetchProductDetails(unseenIds, ctx.config.storeRegion);
    const formatter = new GamepassMessageFormatter();
    const announced = await this.announceItems(ctx, newGames, {
      describe: (game) => ({ itemId: game.productId, title: game.title }),
      format: (game) => formatter.format(ctx.channelId, game),
      markSeen: async (game) => {
        await ctx.db
          .insert(gamepassSeenGames)
          .values({
            productId: game.productId,
            title: game.title,
            firstSeenAt: nowIso,
            announcedAt: nowIso,
          })
          .onConflictDoNothing();
      },
    });

    return {
      itemsAnnounced: announced,
      summary: "Announced new PC Game Pass titles",
      metrics: {
        recentCount: recentIds.length,
        unseenCount: unseenIds.length,
        resolvedCount: newGames.length,
      },
    };
  }

  private async seedGames(
    ctx: JobContext,
    client: GamepassClient,
    recentCount: number,
    unseenIds: readonly string[],
    nowIso: string,
    isColdStart: boolean,
  ): Promise<JobResult> {
    const resolvedGames = await client.fetchProductDetails(unseenIds, ctx.config.storeRegion);
    const titlesById = new Map(resolvedGames.map((game) => [game.productId, game.title]));

    for (const batch of chunkArray(unseenIds, D1_SEED_BATCH_SIZE)) {
      await ctx.db
        .insert(gamepassSeenGames)
        .values(
          batch.map((productId) => ({
            productId,
            title: titlesById.get(productId) ?? null,
            firstSeenAt: nowIso,
            announcedAt: null,
          })),
        )
        .onConflictDoNothing();
    }

    ctx.logger.info(
      {
        jobId: this.id,
        recentCount,
        seededCount: unseenIds.length,
        coldStart: isColdStart,
      },
      "job.gamepass.seeded",
    );

    const metrics = {
      recentCount,
      seededCount: unseenIds.length,
      coldStart: isColdStart,
    };

    if (isColdStart) {
      return {
        itemsAnnounced: 0,
        summary: "Cold-start seeded PC Game Pass titles",
        metrics,
      };
    }

    return {
      itemsAnnounced: 0,
      summary: "Seeded PC Game Pass titles",
      metrics,
    };
  }
}

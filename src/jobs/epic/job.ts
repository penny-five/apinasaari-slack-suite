import { chunkArray } from "../../lib/array";
import { BaseScheduledJob } from "../base-job";
import type { JobSchedule } from "../schedule";
import type { JobChannelKey, JobContext, JobResult } from "../types";
import { type EpicFreeOffer, EpicStoreClient } from "./client";
import { EpicMessageFormatter } from "./formatter";
import { epicSeenOffers } from "./schema";

export class EpicJob extends BaseScheduledJob {
  public override readonly id = "epic";
  public override readonly description =
    "Checks for newly available Epic Games Store free titles and announces them in Slack";
  public override readonly channel: JobChannelKey = "epic";
  public override readonly schedule: JobSchedule = {
    kind: "daily",
    hours: [18, 19],
  };

  public override async run(ctx: JobContext): Promise<JobResult> {
    const client = new EpicStoreClient(ctx.fetchFn);
    const activeOffers = await client.fetchActiveFreeOffers(ctx.config.storeRegion, ctx.now);

    if (activeOffers.length === 0) {
      return {
        itemsAnnounced: 0,
        summary: "No active Epic free offers",
        metrics: { activeCount: 0, unseenCount: 0 },
      };
    }

    const existingRows = await ctx.db
      .select({ offerKey: epicSeenOffers.offerKey })
      .from(epicSeenOffers);
    const seenKeys = new Set(existingRows.map((row) => row.offerKey));
    const unseenOffers = activeOffers.filter((offer) => !seenKeys.has(offer.offerKey));
    const nowIso = ctx.now.toString();

    if (ctx.seed || existingRows.length === 0) {
      return this.seedOffers(
        ctx,
        activeOffers.length,
        unseenOffers,
        nowIso,
        existingRows.length === 0 && !ctx.seed,
      );
    }

    if (unseenOffers.length === 0) {
      return {
        itemsAnnounced: 0,
        summary: "No new Epic free offers",
        metrics: { activeCount: activeOffers.length, unseenCount: 0 },
      };
    }

    const formatter = new EpicMessageFormatter(ctx.config.timeZone);
    const announced = await this.announceItems(ctx, unseenOffers, {
      describe: (offer) => ({ itemId: offer.offerKey, title: offer.title }),
      format: (offer) => formatter.format(ctx.channelId, offer),
      markSeen: async (offer) => {
        await ctx.db
          .insert(epicSeenOffers)
          .values(EpicJob.buildSeenOfferRow(offer, nowIso, nowIso))
          .onConflictDoNothing();
      },
    });

    return {
      itemsAnnounced: announced,
      summary: "Announced new Epic free offers",
      metrics: {
        activeCount: activeOffers.length,
        unseenCount: unseenOffers.length,
      },
    };
  }

  private async seedOffers(
    ctx: JobContext,
    activeCount: number,
    unseenOffers: readonly EpicFreeOffer[],
    nowIso: string,
    isColdStart: boolean,
  ): Promise<JobResult> {
    for (const batch of chunkArray(unseenOffers, 10)) {
      await ctx.db
        .insert(epicSeenOffers)
        .values(batch.map((offer) => EpicJob.buildSeenOfferRow(offer, nowIso, null)))
        .onConflictDoNothing();
    }

    ctx.logger.info(
      {
        jobId: this.id,
        activeCount,
        seededCount: unseenOffers.length,
        coldStart: isColdStart,
      },
      "job.epic.seeded",
    );

    const metrics = {
      activeCount,
      seededCount: unseenOffers.length,
      coldStart: isColdStart,
    };

    if (isColdStart) {
      return {
        itemsAnnounced: 0,
        summary: "Cold-start seeded active Epic offers",
        metrics,
      };
    }

    return {
      itemsAnnounced: 0,
      summary: "Seeded active Epic offers",
      metrics,
    };
  }

  private static buildSeenOfferRow(
    offer: EpicFreeOffer,
    nowIso: string,
    announcedAt: string | null,
  ) {
    return {
      offerKey: offer.offerKey,
      offerId: offer.offerId,
      title: offer.title,
      promoStart: offer.promoStart,
      promoEnd: offer.promoEnd,
      firstSeenAt: nowIso,
      announcedAt,
    };
  }
}

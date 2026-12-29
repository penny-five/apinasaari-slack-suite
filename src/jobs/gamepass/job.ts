import { BaseScheduledJob } from "../base-job";
import type { JobSchedule } from "../schedule";
import type { JobChannelKey, JobContext, JobResult } from "../types";

/**
 * Xbox Game Pass watcher stub.
 *
 * When porting the n8n workflow:
 * 1. Add Game Pass-owned table(s) in `src/jobs/gamepass/schema.ts` and re-export from `src/db/schema.ts`.
 * 2. Fetch catalog for `ctx.config.storeRegion` (`FI`) and validate response with `zod`.
 * 3. Diff against D1; if `ctx.seed` is true, persist current items without posting to Slack.
 * 4. Otherwise post newly added games to `ctx.channelId` via `ctx.slack.postMessage(...)`.
 */
export class GamepassJob extends BaseScheduledJob {
  public override readonly id = "gamepass";
  public override readonly description =
    "Checks for newly added Xbox Game Pass titles and announces them in Slack";
  public override readonly channel: JobChannelKey = "gamepass";
  public override readonly schedule: JobSchedule = {
    kind: "daily",
    hours: [9, 15, 21],
  };

  public override async run(ctx: JobContext): Promise<JobResult> {
    ctx.logger.info(
      {
        jobId: this.id,
        region: ctx.config.storeRegion,
        channelId: ctx.channelId,
        seed: ctx.seed,
      },
      "job.gamepass.stub",
    );

    return {
      itemsAnnounced: 0,
      summary: "Game Pass job stub (awaiting n8n workflow port)",
    };
  }
}

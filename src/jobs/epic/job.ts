import { BaseScheduledJob } from "../base-job";
import type { JobSchedule } from "../schedule";
import type { JobChannelKey, JobContext, JobResult } from "../types";

/**
 * Epic Games Store free games watcher stub.
 *
 * Epic rotates free games on Thursdays at 18:00 Europe/Helsinki (15:00/16:00 UTC
 * depending on DST). Running at 18:00 and 19:00 local time provides an automatic
 * catch-up tick on the free tier where cron invocations do not retry.
 *
 * When porting the n8n workflow:
 * 1. Add Epic-owned table(s) in `src/jobs/epic/schema.ts` and re-export from `src/db/schema.ts`.
 * 2. Fetch free promotions for `ctx.config.storeRegion` (`FI`) and validate with `zod`.
 * 3. Diff against D1; if `ctx.seed` is true, persist active offers without posting to Slack.
 * 4. Otherwise post newly available free games to `ctx.channelId` via `ctx.slack.postMessage(...)`.
 */
export class EpicJob extends BaseScheduledJob {
  public override readonly id = "epic";
  public override readonly description =
    "Checks for newly available Epic Games Store free titles and announces them in Slack";
  public override readonly channel: JobChannelKey = "epic";
  public override readonly schedule: JobSchedule = {
    kind: "weekly",
    daysOfWeek: ["Thu"],
    hours: [18, 19],
  };

  public override async run(ctx: JobContext): Promise<JobResult> {
    ctx.logger.info(
      {
        jobId: this.id,
        region: ctx.config.storeRegion,
        channelId: ctx.channelId,
        seed: ctx.seed,
      },
      "job.epic.stub",
    );

    return {
      itemsAnnounced: 0,
      summary: "Epic Games job stub (awaiting n8n workflow port)",
    };
  }
}

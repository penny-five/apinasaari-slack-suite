import { formatErrorMessage } from "../lib/error";
import type { SlackMessagePayload } from "../slack/blocks";
import { PartialJobFailureError } from "./errors";
import type { JobSchedule } from "./schedule";
import type { JobChannelKey, JobContext, JobResult } from "./types";

interface ItemAnnouncementHandlers<T> {
  readonly describe: (item: T) => { readonly itemId: string; readonly title: string };
  readonly format: (item: T) => SlackMessagePayload;
  readonly markSeen: (item: T) => Promise<void>;
}

interface FailedAnnouncement {
  readonly itemId: string;
  readonly title: string;
  readonly error: string;
}

export abstract class BaseScheduledJob {
  public abstract readonly id: string;
  public abstract readonly description: string;
  public abstract readonly channel: JobChannelKey;
  public abstract readonly schedule: JobSchedule;

  public abstract run(ctx: JobContext): Promise<JobResult>;

  protected async announceItems<T>(
    ctx: JobContext,
    items: readonly T[],
    handlers: ItemAnnouncementHandlers<T>,
  ): Promise<number> {
    let announced = 0;
    const failures: FailedAnnouncement[] = [];

    for (const item of items) {
      const { itemId, title } = handlers.describe(item);
      try {
        const payload = handlers.format(item);
        await ctx.slack.postMessage(payload);
        await handlers.markSeen(item);
        announced += 1;
      } catch (error) {
        const errorMessage = formatErrorMessage(error);
        ctx.logger.error(
          {
            jobId: this.id,
            itemId,
            title,
            error: errorMessage,
          },
          "job.item.announcement_failed",
        );
        failures.push({ itemId, title, error: errorMessage });
      }
    }

    if (failures.length > 0) {
      const details = failures.map((f) => `${f.title} (${f.itemId}): ${f.error}`).join("; ");
      throw new PartialJobFailureError({
        message: `Failed to announce ${failures.length} of ${items.length} item(s): ${details}`,
        itemsAnnounced: announced,
        failedCount: failures.length,
      });
    }

    return announced;
  }
}

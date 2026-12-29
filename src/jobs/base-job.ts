import type { JobSchedule } from "./schedule";
import type { JobChannelKey, JobContext, JobResult } from "./types";

export abstract class BaseScheduledJob {
  public abstract readonly id: string;
  public abstract readonly description: string;
  public abstract readonly channel: JobChannelKey;
  public abstract readonly schedule: JobSchedule;

  public abstract run(ctx: JobContext): Promise<JobResult>;
}

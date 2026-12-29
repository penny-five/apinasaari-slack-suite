import type { BaseScheduledJob } from "./base-job";
import { EpicJob } from "./epic/job";
import { GamepassJob } from "./gamepass/job";

export class JobRegistry {
  private readonly jobs: readonly BaseScheduledJob[];

  public constructor(jobs: readonly BaseScheduledJob[]) {
    this.jobs = jobs;
  }

  public list(): readonly BaseScheduledJob[] {
    return this.jobs;
  }

  public findById(id: string): BaseScheduledJob | undefined {
    return this.jobs.find((job) => job.id === id);
  }
}

export const createDefaultJobRegistry = (): JobRegistry => {
  return new JobRegistry([new GamepassJob(), new EpicJob()]);
};

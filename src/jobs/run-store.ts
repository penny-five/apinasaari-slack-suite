import { and, desc, eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { type JobRunInsert, type JobRunRow, jobRuns } from "../db/schema";

export class JobRunStore {
  private readonly db: Database;

  public constructor(db: Database) {
    this.db = db;
  }

  public async record(entry: JobRunInsert): Promise<void> {
    await this.db.insert(jobRuns).values(entry);
  }

  public async getLatest(jobId: string): Promise<JobRunRow | undefined> {
    const [latest] = await this.db
      .select()
      .from(jobRuns)
      .where(eq(jobRuns.jobId, jobId))
      .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
      .limit(1);

    return latest;
  }

  public async hasCompleted(jobId: string): Promise<boolean> {
    const [completed] = await this.db
      .select({ id: jobRuns.id })
      .from(jobRuns)
      .where(and(eq(jobRuns.jobId, jobId), eq(jobRuns.status, "success")))
      .limit(1);

    return completed !== undefined;
  }

  public async getLastAlertedFailure(jobId: string): Promise<JobRunRow | undefined> {
    const [lastAlerted] = await this.db
      .select()
      .from(jobRuns)
      .where(
        and(eq(jobRuns.jobId, jobId), eq(jobRuns.status, "error"), eq(jobRuns.alertSent, true)),
      )
      .orderBy(desc(jobRuns.startedAt), desc(jobRuns.id))
      .limit(1);

    return lastAlerted;
  }
}

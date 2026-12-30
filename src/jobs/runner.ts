import type { RuntimeConfig } from "../config/env";
import type { Database } from "../db/client";
import { formatErrorMessage } from "../lib/error";
import type { AppLogger } from "../lib/logger";
import {
  elapsedMilliseconds,
  formatFinnishDateTime,
  instantFromIso,
  nowInstant,
} from "../lib/time";
import { buildJobFailureBlocks, buildJobRecoveryBlocks } from "../slack/blocks";
import type { SlackClient } from "../slack/client";
import type { BaseScheduledJob } from "./base-job";
import { PartialJobFailureError } from "./errors";
import { JobRunStore } from "./run-store";
import { ScheduleMatcher } from "./schedule";
import type { JobMetrics, JobResult } from "./types";

interface JobRunnerDependencies {
  readonly db: Database;
  readonly slack: SlackClient;
  readonly config: RuntimeConfig;
  readonly logger: AppLogger;
  readonly fetchFn: typeof fetch;
  readonly alertCooldownMs: number;
}

interface RunOptions {
  readonly now: Temporal.Instant;
  readonly seed: boolean;
}

interface JobRunOutcome {
  readonly jobId: string;
  readonly status: "success" | "error";
  readonly durationMs: number;
  readonly itemsAnnounced: number;
  readonly summary?: string;
  readonly metrics?: JobMetrics;
  readonly errorMessage?: string;
  readonly alertSent: boolean;
}

export class JobRunner {
  private readonly db: Database;
  private readonly runStore: JobRunStore;
  private readonly slack: SlackClient;
  private readonly config: RuntimeConfig;
  private readonly logger: AppLogger;
  private readonly fetchFn: typeof fetch;
  private readonly alertCooldownMs: number;
  private readonly scheduleMatcher: ScheduleMatcher;

  public constructor(deps: JobRunnerDependencies) {
    if (deps.alertCooldownMs <= 0) {
      throw new Error("JobRunner requires a positive alertCooldownMs");
    }
    this.db = deps.db;
    this.runStore = new JobRunStore(deps.db);
    this.slack = deps.slack;
    this.config = deps.config;
    this.logger = deps.logger;
    this.fetchFn = deps.fetchFn;
    this.alertCooldownMs = deps.alertCooldownMs;
    this.scheduleMatcher = new ScheduleMatcher(deps.config.timeZone);
  }

  public async run(job: BaseScheduledJob, options: RunOptions): Promise<JobRunOutcome> {
    const startedAt = options.now.toString();
    const executionStart = nowInstant();
    const channelId = this.config.channels[job.channel];

    try {
      const previousRun = await this.runStore.getLatest(job.id);
      const hasCompletedRun = await this.runStore.hasCompleted(job.id);
      const result = await job.run({
        db: this.db,
        slack: this.slack,
        config: this.config,
        logger: this.logger,
        channelId,
        now: options.now,
        seed: options.seed,
        hasCompletedRun,
        fetchFn: this.fetchFn,
      });

      return this.handleSuccess(
        job.id,
        startedAt,
        executionStart,
        options.seed,
        previousRun?.status === "error",
        result,
      );
    } catch (error) {
      return this.handleFailure(job.id, startedAt, executionStart, options.now, error);
    }
  }

  private async handleSuccess(
    jobId: string,
    startedAt: string,
    executionStart: Temporal.Instant,
    seed: boolean,
    hadPreviousError: boolean,
    result: JobResult,
  ): Promise<JobRunOutcome> {
    const finishedInstant = nowInstant();
    const durationMs = Math.max(0, elapsedMilliseconds(finishedInstant, executionStart));
    let alertSent = false;
    if (hadPreviousError) {
      alertSent = await this.sendRecoveryAlert(jobId, finishedInstant);
    }

    await this.runStore.record({
      jobId,
      status: "success",
      startedAt,
      finishedAt: finishedInstant.toString(),
      durationMs,
      itemsAnnounced: result.itemsAnnounced,
      errorMessage: null,
      alertSent,
    });

    const summary = {
      jobId,
      durationMs,
      itemsAnnounced: result.itemsAnnounced,
      summary: result.summary,
    };
    if (result.metrics) {
      this.logger.info({ ...summary, seed, metrics: result.metrics }, "job.completed");
      return { ...summary, status: "success", alertSent, metrics: result.metrics };
    }
    this.logger.info({ ...summary, seed }, "job.completed");
    return { ...summary, status: "success", alertSent };
  }

  public async runDue(
    jobs: readonly BaseScheduledJob[],
    options: RunOptions,
  ): Promise<JobRunOutcome[]> {
    const dueJobs = jobs.filter((job) => this.scheduleMatcher.isDue(job.schedule, options.now));

    this.logger.info(
      {
        timeZone: this.config.timeZone,
        now: options.now.toString(),
        dueJobs: dueJobs.map((job) => job.id),
      },
      "scheduler.tick",
    );

    const outcomes: JobRunOutcome[] = [];
    for (const job of dueJobs) {
      const outcome = await this.run(job, options);
      outcomes.push(outcome);
    }

    return outcomes;
  }

  private async handleFailure(
    jobId: string,
    startedAt: string,
    executionStart: Temporal.Instant,
    now: Temporal.Instant,
    error: unknown,
  ): Promise<JobRunOutcome> {
    const finishedInstant = nowInstant();
    const finishedAt = finishedInstant.toString();
    const durationMs = Math.max(0, elapsedMilliseconds(finishedInstant, executionStart));
    const errorMessage = formatErrorMessage(error);
    let itemsAnnounced = 0;
    if (error instanceof PartialJobFailureError) {
      itemsAnnounced = error.itemsAnnounced;
      this.logger.error(
        {
          jobId,
          durationMs,
          itemsAnnounced: error.itemsAnnounced,
          failedCount: error.failedCount,
          error: errorMessage,
        },
        "job.failed",
      );
    } else {
      this.logger.error({ jobId, durationMs, error: errorMessage }, "job.failed");
    }

    const alertSent = await this.maybeSendFailureAlert(jobId, errorMessage, now, finishedInstant);

    await this.runStore.record({
      jobId,
      status: "error",
      startedAt,
      finishedAt,
      durationMs,
      itemsAnnounced,
      errorMessage,
      alertSent,
    });

    return {
      jobId,
      status: "error",
      durationMs,
      itemsAnnounced,
      errorMessage,
      alertSent,
    };
  }

  private async shouldSendFailureAlert(jobId: string, now: Temporal.Instant): Promise<boolean> {
    const lastRun = await this.runStore.getLatest(jobId);

    if (!lastRun || lastRun.status === "success") {
      return true;
    }

    const lastAlertedFailure = await this.runStore.getLastAlertedFailure(jobId);
    if (!lastAlertedFailure) {
      return true;
    }

    const elapsedMs = elapsedMilliseconds(now, instantFromIso(lastAlertedFailure.startedAt));
    return elapsedMs >= this.alertCooldownMs;
  }

  private async maybeSendFailureAlert(
    jobId: string,
    errorMessage: string,
    now: Temporal.Instant,
    finishedInstant: Temporal.Instant,
  ): Promise<boolean> {
    try {
      const shouldAlert = await this.shouldSendFailureAlert(jobId, now);
      if (!shouldAlert) {
        return false;
      }

      const timestamp = formatFinnishDateTime(finishedInstant, this.config.timeZone);
      await this.slack.postMessage({
        channel: this.config.channels.alert,
        text: `[${this.config.appEnv}] Ajastettu työ epäonnistui: ${jobId} — ${errorMessage}`,
        blocks: buildJobFailureBlocks({
          appEnv: this.config.appEnv,
          jobId,
          errorMessage,
          timestamp,
        }),
      });
      return true;
    } catch (alertError) {
      this.logger.error(
        { jobId, error: formatErrorMessage(alertError) },
        "job.failure_alert.failed",
      );
      return false;
    }
  }

  private async sendRecoveryAlert(
    jobId: string,
    finishedInstant: Temporal.Instant,
  ): Promise<boolean> {
    try {
      const timestamp = formatFinnishDateTime(finishedInstant, this.config.timeZone);
      await this.slack.postMessage({
        channel: this.config.channels.alert,
        text: `[${this.config.appEnv}] Ajastettu työ palautui: ${jobId}`,
        blocks: buildJobRecoveryBlocks({
          appEnv: this.config.appEnv,
          jobId,
          timestamp,
        }),
      });
      return true;
    } catch (alertError) {
      this.logger.error(
        { jobId, error: formatErrorMessage(alertError) },
        "job.recovery_alert.failed",
      );
      return false;
    }
  }
}

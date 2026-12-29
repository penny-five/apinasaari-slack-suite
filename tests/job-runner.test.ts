import { env } from "cloudflare:workers";
import { desc, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { parseRuntimeConfig } from "../src/config/env";
import { createDb } from "../src/db/client";
import { jobRuns } from "../src/db/schema";
import { BaseScheduledJob } from "../src/jobs/base-job";
import { PartialJobFailureError } from "../src/jobs/errors";
import { JobRunner } from "../src/jobs/runner";
import { type JobSchedule, ScheduleMatcher } from "../src/jobs/schedule";
import type { JobChannelKey, JobContext, JobResult } from "../src/jobs/types";
import { createLogger } from "../src/lib/logger";
import { instantFromIso } from "../src/lib/time";
import { SlackClient } from "../src/slack/client";

class StubJob extends BaseScheduledJob {
  public override readonly id: string;
  public override readonly description: string;
  public override readonly channel: JobChannelKey;
  public override readonly schedule: JobSchedule;
  private readonly executor: (ctx: JobContext) => Promise<JobResult>;

  public constructor(params: {
    readonly id: string;
    readonly channel: JobChannelKey;
    readonly schedule: JobSchedule;
    readonly executor: (ctx: JobContext) => Promise<JobResult>;
  }) {
    super();
    this.id = params.id;
    this.description = `Stub job ${params.id}`;
    this.channel = params.channel;
    this.schedule = params.schedule;
    this.executor = params.executor;
  }

  public override run(ctx: JobContext): Promise<JobResult> {
    return this.executor(ctx);
  }
}

const createSilentLogger = () => {
  return createLogger({
    level: "silent",
    bindings: { component: "test" },
  });
};

describe("Timezone-aware scheduling with Temporal", () => {
  it("matches Europe/Helsinki hours across winter (UTC+2) and summer DST (UTC+3)", () => {
    const matcher = new ScheduleMatcher("Europe/Helsinki");
    const epicSchedule: JobSchedule = {
      kind: "weekly",
      daysOfWeek: ["Thu"],
      hours: [18],
    };

    // Thursday 2026-01-15 16:00 UTC === 18:00 Europe/Helsinki (UTC+2)
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-01-15T16:00:00Z"))).toBe(true);
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-01-15T15:00:00Z"))).toBe(false);

    // Thursday 2026-07-16 15:00 UTC === 18:00 Europe/Helsinki (UTC+3 DST)
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-07-16T15:00:00Z"))).toBe(true);
    expect(matcher.isDue(epicSchedule, instantFromIso("2026-07-16T16:00:00Z"))).toBe(false);
  });
});

describe("JobRunner, D1 persistence, and alert throttling", () => {
  it("records runs in D1, throttles consecutive failure alerts, and alerts on recovery", async () => {
    const db = createDb(env.DB);
    const config = parseRuntimeConfig({ ...env, DRY_RUN: "false" });
    const logger = createSilentLogger();

    const postedBodies: Array<{ channel: string; text: string }> = [];
    const mockFetch: typeof fetch = vi.fn(async (_input, init) => {
      if (typeof init?.body === "string") {
        postedBodies.push(JSON.parse(init.body) as { channel: string; text: string });
      }
      return new Response(JSON.stringify({ ok: true, ts: "1700000000.000100" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const slack = new SlackClient({
      botToken: config.slack.botToken,
      iconEmoji: config.slack.iconEmoji,
      dryRun: false,
      fetchFn: mockFetch,
      logger,
    });
    const runner = new JobRunner({
      db,
      slack,
      config,
      logger,
      fetchFn: mockFetch,
      alertCooldownMs: config.alertCooldownMs,
    });

    let shouldFail = true;
    const seenHasCompletedRun: boolean[] = [];
    const flakyJob = new StubJob({
      id: "flaky-test-job",
      channel: "gamepass",
      schedule: { kind: "hourly" },
      executor: async (ctx) => {
        seenHasCompletedRun.push(ctx.hasCompletedRun);
        if (shouldFail) {
          throw new Error("Upstream API returned 503");
        }
        return { itemsAnnounced: 2, summary: "Announced 2 items" };
      },
    });

    const first = await runner.run(flakyJob, {
      now: instantFromIso("2026-12-29T10:00:00Z"),
      seed: false,
    });
    expect(first.status).toBe("error");
    expect(first.alertSent).toBe(true);
    expect(postedBodies).toHaveLength(1);
    expect(postedBodies[0]?.channel).toBe(config.channels.alert);
    expect(postedBodies[0]?.text).toContain("Job failed: flaky-test-job");

    // Second failure 1 hour later should be throttled (12h cooldown)
    const second = await runner.run(flakyJob, {
      now: instantFromIso("2026-12-29T11:00:00Z"),
      seed: false,
    });
    expect(second.status).toBe("error");
    expect(second.alertSent).toBe(false);
    expect(postedBodies).toHaveLength(1);

    // Recovery run should post a recovery notice
    shouldFail = false;
    const recovery = await runner.run(flakyJob, {
      now: instantFromIso("2026-12-29T12:00:00Z"),
      seed: false,
    });
    expect(recovery.status).toBe("success");
    expect(recovery.itemsAnnounced).toBe(2);
    expect(recovery.alertSent).toBe(true);
    expect(postedBodies).toHaveLength(2);
    expect(postedBodies[1]?.text).toContain("Job recovered: flaky-test-job");

    // Subsequent run after a successful run receives hasCompletedRun = true
    const afterRecovery = await runner.run(flakyJob, {
      now: instantFromIso("2026-12-29T13:00:00Z"),
      seed: false,
    });
    expect(afterRecovery.status).toBe("success");
    expect(seenHasCompletedRun).toEqual([false, false, false, true]);

    const rows = await db
      .select()
      .from(jobRuns)
      .where(eq(jobRuns.jobId, "flaky-test-job"))
      .orderBy(desc(jobRuns.id));
    expect(rows).toHaveLength(4);
  });

  it("isolates errors so a failing job does not block other due jobs", async () => {
    const db = createDb(env.DB);
    const config = parseRuntimeConfig(env);
    const logger = createSilentLogger();
    const fetchFn: typeof fetch = (input, init) => fetch(input, init);
    const slack = new SlackClient({
      botToken: config.slack.botToken,
      iconEmoji: config.slack.iconEmoji,
      dryRun: true,
      fetchFn,
      logger,
    });
    const runner = new JobRunner({
      db,
      slack,
      config,
      logger,
      fetchFn,
      alertCooldownMs: config.alertCooldownMs,
    });

    const failingJob = new StubJob({
      id: "isolated-fail",
      channel: "gamepass",
      schedule: { kind: "hourly" },
      executor: async () => {
        throw new Error("Boom");
      },
    });

    const healthyJob = new StubJob({
      id: "isolated-ok",
      channel: "epic",
      schedule: { kind: "hourly" },
      executor: async (ctx) => {
        expect(ctx.channelId).toBe(config.channels.epic);
        return { itemsAnnounced: 1, summary: "OK" };
      },
    });

    const outcomes = await runner.runDue([failingJob, healthyJob], {
      now: instantFromIso("2026-12-29T12:00:00Z"),
      seed: false,
    });

    expect(outcomes).toHaveLength(2);
    expect(outcomes[0]?.status).toBe("error");
    expect(outcomes[1]?.status).toBe("success");
  });

  it("propagates structured metrics and records partial announcements on PartialJobFailureError", async () => {
    const db = createDb(env.DB);
    const config = parseRuntimeConfig(env);
    const logger = createSilentLogger();
    const fetchFn: typeof fetch = (input, init) => fetch(input, init);
    const slack = new SlackClient({
      botToken: config.slack.botToken,
      iconEmoji: config.slack.iconEmoji,
      dryRun: true,
      fetchFn,
      logger,
    });
    const runner = new JobRunner({
      db,
      slack,
      config,
      logger,
      fetchFn,
      alertCooldownMs: config.alertCooldownMs,
    });

    const metricsJob = new StubJob({
      id: "metrics-test-job",
      channel: "epic",
      schedule: { kind: "hourly" },
      executor: async () => {
        return {
          itemsAnnounced: 0,
          summary: "No new offers",
          metrics: { activeCount: 3, unseenCount: 0 },
        };
      },
    });

    const partialFailJob = new StubJob({
      id: "partial-fail-job",
      channel: "gamepass",
      schedule: { kind: "hourly" },
      executor: async () => {
        throw new PartialJobFailureError({
          message: "Failed to announce 1 of 3 item(s)",
          itemsAnnounced: 2,
          failedCount: 1,
        });
      },
    });

    const okOutcome = await runner.run(metricsJob, {
      now: instantFromIso("2026-12-29T13:00:00Z"),
      seed: false,
    });
    expect(okOutcome.status).toBe("success");
    expect(okOutcome.metrics).toEqual({ activeCount: 3, unseenCount: 0 });

    const partialOutcome = await runner.run(partialFailJob, {
      now: instantFromIso("2026-12-29T13:00:00Z"),
      seed: false,
    });
    expect(partialOutcome.status).toBe("error");
    expect(partialOutcome.itemsAnnounced).toBe(2);

    const [recorded] = await db
      .select()
      .from(jobRuns)
      .where(eq(jobRuns.jobId, "partial-fail-job"))
      .orderBy(desc(jobRuns.id))
      .limit(1);
    expect(recorded?.status).toBe("error");
    expect(recorded?.itemsAnnounced).toBe(2);
  });
});

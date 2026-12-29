import { type Context, Hono } from "hono";
import { z } from "zod";
import { PollInteractionHandler } from "./commands/poll/interaction-handler";
import type { CommandRegistry } from "./commands/registry";
import { slackSlashCommandSchema } from "./commands/types";
import { parseRuntimeConfig, type WorkerEnv } from "./config/env";
import { createDb } from "./db/client";
import type { EventRegistry } from "./events/registry";
import { slackEventEnvelopeSchema } from "./events/types";
import type { JobRegistry } from "./jobs/registry";
import { JobRunner } from "./jobs/runner";
import { type AppLogger, createLogger } from "./lib/logger";
import { nowInstant } from "./lib/time";
import { SlackClient } from "./slack/client";
import {
  createSlackSignatureMiddleware,
  type SlackVerifiedVariables,
  timingSafeEqualStrings,
} from "./slack/verifier";

type AppContext = Context<{
  Bindings: WorkerEnv;
  Variables: SlackVerifiedVariables;
}>;

const slackInteractionPayloadSchema = z.object({
  type: z.string().min(1),
});

interface WorkerAppDependencies {
  readonly jobRegistry: JobRegistry;
  readonly commandRegistry: CommandRegistry;
  readonly eventRegistry: EventRegistry;
  readonly fetchFn: typeof fetch;
}

export class WorkerApp {
  public readonly handler: Hono<{
    Bindings: WorkerEnv;
    Variables: SlackVerifiedVariables;
  }>;

  private readonly jobRegistry: JobRegistry;
  private readonly commandRegistry: CommandRegistry;
  private readonly eventRegistry: EventRegistry;
  private readonly pollInteractionHandler: PollInteractionHandler;
  private readonly fetchFn: typeof fetch;

  public constructor(deps: WorkerAppDependencies) {
    this.jobRegistry = deps.jobRegistry;
    this.commandRegistry = deps.commandRegistry;
    this.eventRegistry = deps.eventRegistry;
    this.pollInteractionHandler = new PollInteractionHandler();
    this.fetchFn = deps.fetchFn;

    this.handler = new Hono<{
      Bindings: WorkerEnv;
      Variables: SlackVerifiedVariables;
    }>();

    this.registerRoutes();
  }

  private parseFormEncoded(rawBody: string): Record<string, string> {
    const params = new URLSearchParams(rawBody);
    const result: Record<string, string> = {};
    for (const [key, value] of params.entries()) {
      result[key] = value;
    }
    return result;
  }

  private createSlackClient(env: WorkerEnv, logger: AppLogger): SlackClient {
    const config = parseRuntimeConfig(env);
    return new SlackClient({
      botToken: config.slack.botToken,
      iconEmoji: config.slack.iconEmoji,
      dryRun: config.dryRun,
      fetchFn: this.fetchFn,
      logger,
    });
  }

  private createRequestLogger(env: WorkerEnv, route: string): AppLogger {
    const config = parseRuntimeConfig(env);
    return createLogger({
      level: config.logLevel,
      bindings: { component: "worker-app", env: config.appEnv, route },
    });
  }

  private parseSeedQuery(seedParam: string | undefined): boolean | null {
    if (seedParam === undefined || seedParam === "false") {
      return false;
    }
    return seedParam === "true" ? true : null;
  }

  private handleSlackInteraction(c: AppContext): Response {
    const logger = this.createRequestLogger(c.env, "/slack/interactions");
    const rawBody = c.get("slackRawBody");
    const rawPayload = new URLSearchParams(rawBody).get("payload");

    if (!rawPayload) {
      return c.json({ error: "Missing interaction payload" }, 400);
    }

    let jsonPayload: unknown;
    try {
      jsonPayload = JSON.parse(rawPayload);
    } catch {
      return c.json({ error: "Malformed JSON interaction payload" }, 400);
    }

    const parsed = slackInteractionPayloadSchema.safeParse(jsonPayload);
    if (!parsed.success) {
      return c.json({ error: "Invalid interaction payload" }, 400);
    }

    logger.info({ type: parsed.data.type }, "slack.interaction.received");

    const db = createDb(c.env.DB);
    const slack = this.createSlackClient(c.env, logger);
    const jobPromise = this.pollInteractionHandler.handle({ db, slack, logger }, jsonPayload);
    this.scheduleBackground(c, jobPromise);
    return c.body(null, 200);
  }

  private registerRoutes(): void {
    this.handler.onError((error, c) => {
      const logger = createLogger({
        level: "error",
        bindings: { component: "worker-app", path: c.req.path, method: c.req.method },
      });
      logger.error({ err: error }, "http.unhandled_error");
      return c.json({ error: "Internal server error" }, 500);
    });

    this.handler.get("/health", (c) => this.handleHealth(c));
    this.handler.post(
      "/slack/commands",
      (c, next) =>
        createSlackSignatureMiddleware(this.createRequestLogger(c.env, c.req.path))(c, next),
      (c) => this.handleSlackCommand(c),
    );
    this.handler.post(
      "/slack/interactions",
      (c, next) =>
        createSlackSignatureMiddleware(this.createRequestLogger(c.env, c.req.path))(c, next),
      (c) => this.handleSlackInteraction(c),
    );
    this.handler.post(
      "/slack/events",
      (c, next) =>
        createSlackSignatureMiddleware(this.createRequestLogger(c.env, c.req.path))(c, next),
      (c) => this.handleSlackEvent(c),
    );
    this.handler.post("/dev/jobs/:id", (c) => this.handleDevJobTrigger(c));
  }

  private handleHealth(c: AppContext): Response {
    const config = parseRuntimeConfig(c.env);
    return c.json({
      ok: true,
      env: config.appEnv,
      region: config.storeRegion,
      timeZone: config.timeZone,
      jobs: this.jobRegistry.list().map((job) => job.id),
    });
  }

  private async handleSlackCommand(c: AppContext): Promise<Response> {
    const config = parseRuntimeConfig(c.env);
    const logger = this.createRequestLogger(c.env, "/slack/commands");
    const rawBody = c.get("slackRawBody");
    const parsed = slackSlashCommandSchema.safeParse(this.parseFormEncoded(rawBody));

    if (!parsed.success) {
      return c.json({ error: "Invalid Slack command payload" }, 400);
    }

    const db = createDb(c.env.DB);
    const slack = this.createSlackClient(c.env, logger);

    const response = await this.commandRegistry.dispatch({
      payload: parsed.data,
      db,
      ai: c.env.AI,
      slack,
      config,
      fetchFn: this.fetchFn,
      logger,
      waitUntil: (promise) => this.scheduleBackground(c, promise),
    });

    return c.json(response);
  }

  private handleSlackEvent(c: AppContext): Response {
    const config = parseRuntimeConfig(c.env);
    const logger = this.createRequestLogger(c.env, "/slack/events");
    const rawBody = c.get("slackRawBody");

    let jsonPayload: unknown;
    try {
      jsonPayload = JSON.parse(rawBody);
    } catch {
      return c.json({ error: "Malformed JSON event payload" }, 400);
    }

    const parsed = slackEventEnvelopeSchema.safeParse(jsonPayload);
    if (!parsed.success) {
      return c.json({ error: "Invalid Slack event payload" }, 400);
    }

    if (parsed.data.type === "url_verification") {
      return c.json({ challenge: parsed.data.challenge });
    }

    const retryNum = c.req.header("x-slack-retry-num");
    if (retryNum !== undefined) {
      logger.info({ retryNum, eventId: parsed.data.event_id }, "slack.event.retry_ignored");
      return c.body(null, 200);
    }

    const db = createDb(c.env.DB);
    const slack = this.createSlackClient(c.env, logger);

    const dispatchPromise = this.eventRegistry.dispatch({
      eventId: parsed.data.event_id,
      event: parsed.data.event,
      db,
      ai: c.env.AI,
      slack,
      config,
      fetchFn: this.fetchFn,
      logger,
    });

    this.scheduleBackground(c, dispatchPromise);
    return c.body(null, 200);
  }

  private scheduleBackground(c: AppContext, promise: Promise<unknown>): void {
    try {
      c.executionCtx.waitUntil(promise);
    } catch {
      // Allows direct unit invocations without an ExecutionContext
      void promise;
    }
  }

  private async handleDevJobTrigger(c: AppContext): Promise<Response> {
    const config = parseRuntimeConfig(c.env);
    if (config.appEnv !== "dev") {
      return c.json({ error: "Not found" }, 404);
    }

    const authHeader = c.req.header("authorization");
    const expectedHeader = config.devAdminToken ? `Bearer ${config.devAdminToken}` : "";
    if (!authHeader || !expectedHeader || !timingSafeEqualStrings(authHeader, expectedHeader)) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const jobId = c.req.param("id");
    if (!jobId) {
      return c.json({ error: "Missing job id" }, 400);
    }

    const job = this.jobRegistry.findById(jobId);
    if (!job) {
      return c.json({ error: `Unknown job: ${jobId}` }, 404);
    }

    const seed = this.parseSeedQuery(c.req.query("seed"));
    if (seed === null) {
      return c.json({ error: "Query parameter 'seed' must be 'true' or 'false'" }, 400);
    }

    const logger = this.createRequestLogger(c.env, "/dev/jobs/:id");
    const runner = new JobRunner({
      db: createDb(c.env.DB),
      slack: this.createSlackClient(c.env, logger),
      config,
      logger,
      fetchFn: this.fetchFn,
      alertCooldownMs: config.alertCooldownMs,
    });

    const outcome = await runner.run(job, { now: nowInstant(), seed });
    return c.json(outcome, outcome.status === "success" ? 200 : 500);
  }
}

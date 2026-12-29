import { WorkerApp } from "./app";
import { createDefaultCommandRegistry } from "./commands/registry";
import { parseRuntimeConfig, type WorkerEnv } from "./config/env";
import { createDb } from "./db/client";
import { createDefaultEventRegistry } from "./events/registry";
import { createDefaultJobRegistry } from "./jobs/registry";
import { JobRunner } from "./jobs/runner";
import { createLogger } from "./lib/logger";
import { instantFromEpochMs } from "./lib/time";
import { SlackClient } from "./slack/client";

const jobRegistry = createDefaultJobRegistry();
const commandRegistry = createDefaultCommandRegistry(jobRegistry);
const eventRegistry = createDefaultEventRegistry();
const boundFetch: typeof fetch = (input, init) => fetch(input, init);
const app = new WorkerApp({ jobRegistry, commandRegistry, eventRegistry, fetchFn: boundFetch });

export default {
  fetch: (
    request: Request,
    env: WorkerEnv,
    ctx: ExecutionContext,
  ): Response | Promise<Response> => {
    return app.handler.fetch(request, env, ctx);
  },

  scheduled: async (
    controller: ScheduledController,
    env: WorkerEnv,
    _ctx: ExecutionContext,
  ): Promise<void> => {
    const config = parseRuntimeConfig(env);
    const logger = createLogger({
      level: config.logLevel,
      bindings: { component: "scheduler", env: config.appEnv },
    });
    const db = createDb(env.DB);
    const slack = new SlackClient({
      botToken: config.slack.botToken,
      iconEmoji: config.slack.iconEmoji,
      dryRun: config.dryRun,
      fetchFn: boundFetch,
      logger,
    });
    const runner = new JobRunner({
      db,
      slack,
      config,
      logger,
      fetchFn: boundFetch,
      alertCooldownMs: config.alertCooldownMs,
    });

    await runner.runDue(jobRegistry.list(), {
      now: instantFromEpochMs(controller.scheduledTime),
      seed: false,
    });
  },
} satisfies ExportedHandler<WorkerEnv>;

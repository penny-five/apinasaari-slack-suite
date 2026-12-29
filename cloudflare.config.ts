import { bindings, defineConfig, triggers } from "cf/config";

type AppEnv = "dev" | "prod";
type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";

interface BaseEnvironmentSettings {
  readonly worker: {
    readonly name: string;
  };
  readonly d1: {
    readonly name: string;
    readonly id: string;
  };
  readonly locale: {
    readonly storeRegion: string;
    readonly timeZone: string;
  };
  readonly runtime: {
    readonly logLevel: LogLevel;
    readonly alertCooldownMs: number;
    readonly slackMaxDriftSeconds: number;
    readonly slackIconEmoji: string;
    readonly messageAnalysisEmoji: string;
  };
}

interface DevEnvironmentSettings extends BaseEnvironmentSettings {
  readonly channels: {
    readonly default: string;
    readonly gamepass?: string;
    readonly epic?: string;
    readonly alert?: string;
  };
}

interface ProdEnvironmentSettings extends BaseEnvironmentSettings {
  readonly channels: {
    readonly default?: never;
    readonly gamepass: string;
    readonly epic: string;
    readonly alert: string;
  };
}

interface EnvironmentsConfig {
  readonly dev: DevEnvironmentSettings;
  readonly prod: ProdEnvironmentSettings;
}

const ENVIRONMENTS: EnvironmentsConfig = {
  dev: {
    worker: {
      name: "apinasaari-slack-suite-dev",
    },
    d1: {
      name: "apinasaari-slack-suite-db-dev",
      id: "21d807ba-8cd2-4b75-8c79-87b09fc86f3c",
    },
    locale: {
      storeRegion: "FI",
      timeZone: "Europe/Helsinki",
    },
    channels: {
      default: "C4X68FGB1",
    },
    runtime: {
      logLevel: "debug",
      alertCooldownMs: 12 * 60 * 60 * 1000,
      slackMaxDriftSeconds: 300,
      slackIconEmoji: ":si-daddari:",
      messageAnalysisEmoji: "si-daddari",
    },
  },
  prod: {
    worker: {
      name: "apinasaari-slack-suite-prod",
    },
    d1: {
      name: "apinasaari-slack-suite-db-prod",
      id: "885673f9-9ea9-4de2-92d7-a548bf81781e",
    },
    locale: {
      storeRegion: "FI",
      timeZone: "Europe/Helsinki",
    },
    channels: {
      gamepass: "C85D6SB5Z",
      epic: "C85D6SB5Z",
      alert: "C4X68FGB1",
    },
    runtime: {
      logLevel: "info",
      alertCooldownMs: 12 * 60 * 60 * 1000,
      slackMaxDriftSeconds: 300,
      slackIconEmoji: ":si-daddari:",
      messageAnalysisEmoji: "si-daddari",
    },
  },
};

const MODE_TO_APP_ENV: Record<string, AppEnv> = {
  dev: "dev",
  development: "dev",
  test: "dev",
  prod: "prod",
  production: "prod",
};

const resolveAppEnv = (mode: string | undefined): AppEnv => {
  const resolved = mode !== undefined ? MODE_TO_APP_ENV[mode] : undefined;
  if (!resolved) {
    throw new Error(
      `Unsupported Cloudflare config mode: ${String(mode)}. Pass "--mode dev" or "--mode prod" explicitly.`,
    );
  }
  return resolved;
};

export default defineConfig(({ mode }) => {
  // Account-level `cf` commands (e.g. `cf auth login`, `cf d1 create`, `cf tags ...`)
  // evaluate this file with `mode === undefined`. Returning `{}` keeps those commands
  // working while still requiring an explicit `--mode dev` or `--mode prod` for Worker builds/deploys.
  if (mode === undefined) {
    return {};
  }

  const appEnv = resolveAppEnv(mode);
  const settings = ENVIRONMENTS[appEnv];

  return {
    worker: {
      name: settings.worker.name,
      entrypoint: "./src/index.ts",
      compatibilityDate: "2026-12-29",
      compatibilityFlags: ["nodejs_compat"],
      observability: {
        enabled: true,
        headSamplingRate: 1,
      },
      // Free tier allows 5 Cron Triggers per account. Using 1 hourly trigger per Worker
      // (2 total across dev + prod) drives our internal Europe/Helsinki job scheduler.
      triggers: [
        triggers.scheduled({
          schedule: "0 * * * *",
        }),
      ],
      env: {
        DB: bindings.d1({
          name: settings.d1.name,
          id: settings.d1.id,
          jurisdiction: "eu",
        }),
        AI:
          mode === "test"
            ? undefined
            : bindings.ai({
                dev: {
                  remote: true,
                },
              }),
        APP_ENV: bindings.text(appEnv),
        LOCALE: bindings.json(settings.locale),
        CHANNELS: bindings.json(settings.channels),
        RUNTIME: bindings.json(settings.runtime),
        DRY_RUN: bindings.text("false"),
        SLACK_BOT_TOKEN: bindings.secret(),
        SLACK_SIGNING_SECRET: bindings.secret(),
        DEV_ADMIN_TOKEN: appEnv === "dev" ? bindings.secret() : undefined,
      },
    },
  };
});

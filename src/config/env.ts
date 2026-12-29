import { z } from "zod";

type AppLogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";

export interface WorkerEnv {
  readonly DB: D1Database;
  readonly AI: Ai;
  readonly APP_ENV: string;
  readonly LOCALE: unknown;
  readonly CHANNELS: unknown;
  readonly RUNTIME: unknown;
  readonly DRY_RUN: string;
  readonly SLACK_BOT_TOKEN: string;
  readonly SLACK_SIGNING_SECRET: string;
  readonly DEV_ADMIN_TOKEN?: string;
}

const nonEmptyString = z.string().trim().min(1);
const slackReactionName = nonEmptyString.refine((value) => !value.includes(":"), {
  message: "Slack reaction name must not contain colons (use 'si-daddari', not ':si-daddari:')",
});

const sharedEnvFields = {
  LOCALE: z.object({
    storeRegion: nonEmptyString,
    timeZone: nonEmptyString,
  }),
  RUNTIME: z.object({
    logLevel: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]),
    alertCooldownMs: z.number().int().positive(),
    slackMaxDriftSeconds: z.number().int().positive(),
    slackIconEmoji: nonEmptyString,
    messageAnalysisEmoji: slackReactionName,
  }),
  DRY_RUN: z.enum(["true", "false"]),
  SLACK_BOT_TOKEN: nonEmptyString,
  SLACK_SIGNING_SECRET: nonEmptyString,
};

const devChannelsSchema = z
  .strictObject({
    default: nonEmptyString.optional(),
    gamepass: nonEmptyString.optional(),
    epic: nonEmptyString.optional(),
    alert: nonEmptyString.optional(),
  })
  .superRefine((channels, ctx) => {
    const requiredKeys = ["gamepass", "epic", "alert"] as const;
    for (const key of requiredKeys) {
      if (channels[key] === undefined && channels.default === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Channel '${key}' must be set explicitly or via CHANNELS.default in dev`,
        });
      }
    }
  });

const prodChannelsSchema = z.strictObject({
  gamepass: nonEmptyString,
  epic: nonEmptyString,
  alert: nonEmptyString,
});

const devEnvSchema = z.object({
  ...sharedEnvFields,
  APP_ENV: z.literal("dev"),
  CHANNELS: devChannelsSchema,
  DEV_ADMIN_TOKEN: nonEmptyString,
});

const prodEnvSchema = z.object({
  ...sharedEnvFields,
  APP_ENV: z.literal("prod"),
  CHANNELS: prodChannelsSchema,
  DEV_ADMIN_TOKEN: z.string().optional(),
});

const envSchema = z.discriminatedUnion("APP_ENV", [devEnvSchema, prodEnvSchema]);

export interface RuntimeConfig {
  readonly appEnv: "dev" | "prod";
  readonly storeRegion: string;
  readonly timeZone: string;
  readonly logLevel: AppLogLevel;
  readonly alertCooldownMs: number;
  readonly slackMaxDriftSeconds: number;
  readonly messageAnalysisEmoji: string;
  readonly dryRun: boolean;
  readonly channels: {
    readonly gamepass: string;
    readonly epic: string;
    readonly alert: string;
  };
  readonly slack: {
    readonly botToken: string;
    readonly signingSecret: string;
    readonly iconEmoji: string;
  };
  readonly devAdminToken: string | undefined;
}

const resolveDevChannel = (
  explicit: string | undefined,
  fallback: string | undefined,
  key: string,
): string => {
  const value = explicit ?? fallback;
  if (!value) {
    throw new Error(`Missing required dev channel '${key}'`);
  }
  return value;
};

export const parseRuntimeConfig = (env: WorkerEnv): RuntimeConfig => {
  const parsed = envSchema.parse({
    APP_ENV: env.APP_ENV,
    LOCALE: env.LOCALE,
    CHANNELS: env.CHANNELS,
    RUNTIME: env.RUNTIME,
    DRY_RUN: env.DRY_RUN,
    SLACK_BOT_TOKEN: env.SLACK_BOT_TOKEN,
    SLACK_SIGNING_SECRET: env.SLACK_SIGNING_SECRET,
    DEV_ADMIN_TOKEN: env.DEV_ADMIN_TOKEN,
  });

  const channels =
    parsed.APP_ENV === "dev"
      ? {
          gamepass: resolveDevChannel(
            parsed.CHANNELS.gamepass,
            parsed.CHANNELS.default,
            "gamepass",
          ),
          epic: resolveDevChannel(parsed.CHANNELS.epic, parsed.CHANNELS.default, "epic"),
          alert: resolveDevChannel(parsed.CHANNELS.alert, parsed.CHANNELS.default, "alert"),
        }
      : parsed.CHANNELS;

  return {
    appEnv: parsed.APP_ENV,
    storeRegion: parsed.LOCALE.storeRegion,
    timeZone: parsed.LOCALE.timeZone,
    logLevel: parsed.RUNTIME.logLevel,
    alertCooldownMs: parsed.RUNTIME.alertCooldownMs,
    slackMaxDriftSeconds: parsed.RUNTIME.slackMaxDriftSeconds,
    messageAnalysisEmoji: parsed.RUNTIME.messageAnalysisEmoji,
    dryRun: parsed.DRY_RUN === "true",
    channels,
    slack: {
      botToken: parsed.SLACK_BOT_TOKEN,
      signingSecret: parsed.SLACK_SIGNING_SECRET,
      iconEmoji: parsed.RUNTIME.slackIconEmoji,
    },
    devAdminToken: parsed.APP_ENV === "dev" ? parsed.DEV_ADMIN_TOKEN : undefined,
  };
};

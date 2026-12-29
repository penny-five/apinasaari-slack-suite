import pino, { type LevelWithSilent, type Logger } from "pino";

export type AppLogger = Logger;

interface CreateLoggerOptions {
  readonly level: LevelWithSilent;
  readonly bindings: Record<string, unknown>;
}

export const createLogger = (options: CreateLoggerOptions): AppLogger => {
  return pino({
    level: options.level,
    base: options.bindings,
    browser: {
      asObject: true,
    },
  });
};

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { parseRuntimeConfig } from "./env";

describe("Environment channel configuration", () => {
  it("resolves omitted bot channels from CHANNELS.default in dev and honors explicit overrides", () => {
    const fromDefault = parseRuntimeConfig({
      ...env,
      APP_ENV: "dev",
      CHANNELS: { default: "C0000000DEV" },
    });
    expect(fromDefault.channels).toEqual({
      gamepass: "C0000000DEV",
      epic: "C0000000DEV",
      alert: "C0000000DEV",
    });

    const withOverride = parseRuntimeConfig({
      ...env,
      APP_ENV: "dev",
      CHANNELS: { default: "C0000000DEV", epic: "C0000000EPX" },
    });
    expect(withOverride.channels).toEqual({
      gamepass: "C0000000DEV",
      epic: "C0000000EPX",
      alert: "C0000000DEV",
    });
  });

  it("rejects missing bot channels in dev when CHANNELS.default is absent", () => {
    expect(() => {
      return parseRuntimeConfig({
        ...env,
        APP_ENV: "dev",
        CHANNELS: { gamepass: "C0000000GP1" },
      });
    }).toThrow();
  });

  it("requires explicit channels and rejects CHANNELS.default in prod", () => {
    const validProd = parseRuntimeConfig({
      ...env,
      APP_ENV: "prod",
      CHANNELS: {
        gamepass: "C0000000GP1",
        epic: "C0000000EP1",
        alert: "C0000000AL1",
      },
    });
    expect(validProd.channels).toEqual({
      gamepass: "C0000000GP1",
      epic: "C0000000EP1",
      alert: "C0000000AL1",
    });

    expect(() => {
      return parseRuntimeConfig({
        ...env,
        APP_ENV: "prod",
        CHANNELS: { default: "C0000000DEV" },
      });
    }).toThrow();

    expect(() => {
      return parseRuntimeConfig({
        ...env,
        APP_ENV: "prod",
        CHANNELS: {
          default: "C0000000DEV",
          gamepass: "C0000000GP1",
          epic: "C0000000EP1",
          alert: "C0000000AL1",
        },
      });
    }).toThrow();
  });

  it("validates RUNTIME.messageAnalysisEmoji and rejects colon-wrapped reaction names", () => {
    const valid = parseRuntimeConfig(env);
    expect(valid.messageAnalysisEmoji).toBe("si-daddari");

    const baseRuntime = env.RUNTIME as Record<string, unknown>;
    expect(() => {
      return parseRuntimeConfig({
        ...env,
        RUNTIME: {
          ...baseRuntime,
          messageAnalysisEmoji: ":si-daddari:",
        },
      });
    }).toThrow();
  });
});

import type { MiddlewareHandler } from "hono";
import { parseRuntimeConfig, type WorkerEnv } from "../config/env";
import type { AppLogger } from "../lib/logger";
import { nowInstant, toEpochSeconds } from "../lib/time";

const SIGNATURE_VERSION = "v0";

interface SlackRequestVerifierOptions {
  readonly signingSecret: string;
  readonly maxDriftSeconds: number;
}

interface VerifySlackRequestInput {
  readonly timestamp: string | undefined;
  readonly signature: string | undefined;
  readonly rawBody: string;
  readonly nowSeconds: number;
}

export interface SlackVerifiedVariables {
  slackRawBody: string;
}

export const timingSafeEqualStrings = (a: string, b: string): boolean => {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);

  if (aBytes.byteLength !== bBytes.byteLength) {
    return false;
  }

  return crypto.subtle.timingSafeEqual(aBytes, bBytes);
};

export class SlackRequestVerifier {
  private readonly signingSecret: string;
  private readonly maxDriftSeconds: number;

  public constructor(options: SlackRequestVerifierOptions) {
    if (options.signingSecret.length === 0) {
      throw new Error("SlackRequestVerifier requires a non-empty signingSecret");
    }
    if (options.maxDriftSeconds <= 0) {
      throw new Error("SlackRequestVerifier requires a positive maxDriftSeconds");
    }
    this.signingSecret = options.signingSecret;
    this.maxDriftSeconds = options.maxDriftSeconds;
  }

  public async computeSignature(timestamp: string, rawBody: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(this.signingSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );

    const baseString = `${SIGNATURE_VERSION}:${timestamp}:${rawBody}`;
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(baseString));
    const hex = Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );

    return `${SIGNATURE_VERSION}=${hex}`;
  }

  public async verify(input: VerifySlackRequestInput): Promise<boolean> {
    if (!input.timestamp || !input.signature) {
      return false;
    }

    if (!/^\d+$/.test(input.timestamp)) {
      return false;
    }

    const requestSeconds = Number(input.timestamp);
    if (Math.abs(input.nowSeconds - requestSeconds) > this.maxDriftSeconds) {
      return false;
    }

    const expected = await this.computeSignature(input.timestamp, input.rawBody);
    return timingSafeEqualStrings(expected, input.signature);
  }
}

export const createSlackSignatureMiddleware = (
  logger: AppLogger,
): MiddlewareHandler<{
  Bindings: WorkerEnv;
  Variables: SlackVerifiedVariables;
}> => {
  return async (c, next) => {
    const config = parseRuntimeConfig(c.env);
    const rawBody = await c.req.text();
    const timestamp = c.req.header("x-slack-request-timestamp");
    const signature = c.req.header("x-slack-signature");
    const verifier = new SlackRequestVerifier({
      signingSecret: config.slack.signingSecret,
      maxDriftSeconds: config.slackMaxDriftSeconds,
    });

    const isValid = await verifier.verify({
      timestamp,
      signature,
      rawBody,
      nowSeconds: toEpochSeconds(nowInstant()),
    });

    if (!isValid) {
      logger.warn(
        {
          path: c.req.path,
          hasTimestamp: Boolean(timestamp),
          hasSignature: Boolean(signature),
        },
        "slack.signature.rejected",
      );
      return c.json({ error: "Invalid Slack signature" }, 401);
    }

    c.set("slackRawBody", rawBody);
    await next();
    return;
  };
};

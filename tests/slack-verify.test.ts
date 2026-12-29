import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { WorkerApp } from "../src/app";
import { createDefaultCommandRegistry } from "../src/commands/registry";
import { createDefaultJobRegistry } from "../src/jobs/registry";
import { nowInstant, toEpochSeconds } from "../src/lib/time";
import { SlackRequestVerifier } from "../src/slack/verifier";

const createTestApp = () => {
  const jobRegistry = createDefaultJobRegistry();
  const commandRegistry = createDefaultCommandRegistry(jobRegistry);
  return new WorkerApp({
    jobRegistry,
    commandRegistry,
    fetchFn: (input, init) => fetch(input, init),
  }).handler;
};

describe("Slack signature verification and commands", () => {
  const app = createTestApp();

  it("accepts a valid HMAC-SHA256 signature within the replay window", async () => {
    const verifier = new SlackRequestVerifier({
      signingSecret: "secret-key",
      maxDriftSeconds: 300,
    });
    const timestamp = "1798545600";
    const rawBody = "command=%2Fsi&text=help";
    const signature = await verifier.computeSignature(timestamp, rawBody);

    const ok = await verifier.verify({
      timestamp,
      signature,
      rawBody,
      nowSeconds: 1798545650,
    });
    expect(ok).toBe(true);
  });

  it("rejects tampered bodies and expired timestamps", async () => {
    const verifier = new SlackRequestVerifier({
      signingSecret: "secret-key",
      maxDriftSeconds: 300,
    });
    const timestamp = "1798545600";
    const rawBody = "command=%2Fsi&text=help";
    const signature = await verifier.computeSignature(timestamp, rawBody);

    const tampered = await verifier.verify({
      timestamp,
      signature,
      rawBody: `${rawBody}&extra=1`,
      nowSeconds: 1798545650,
    });
    expect(tampered).toBe(false);

    const expired = await verifier.verify({
      timestamp,
      signature,
      rawBody,
      nowSeconds: 1798546001,
    });
    expect(expired).toBe(false);
  });

  it("rejects unsigned POST /slack/commands with 401", async () => {
    const res = await app.request(
      "/slack/commands",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "command=%2Fsi&text=status",
      },
      env,
    );
    expect(res.status).toBe(401);
  });

  it("handles signed /si-dev status commands", async () => {
    const verifier = new SlackRequestVerifier({
      signingSecret: env.SLACK_SIGNING_SECRET,
      maxDriftSeconds: 300,
    });
    const timestamp = String(toEpochSeconds(nowInstant()));
    const rawBody = new URLSearchParams({
      command: "/si-dev",
      text: "status",
      user_id: "U123456",
      user_name: "tester",
      channel_id: "C0000000DEV",
      response_url: "https://hooks.slack.com/commands/T000/B000/XXX",
    }).toString();

    const signature = await verifier.computeSignature(timestamp, rawBody);

    const res = await app.request(
      "/slack/commands",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "x-slack-request-timestamp": timestamp,
          "x-slack-signature": signature,
        },
        body: rawBody,
      },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { response_type: string; text: string };
    expect(body.response_type).toBe("ephemeral");
    expect(body.text).toContain("SI-daddari (dev) status");
  });
});

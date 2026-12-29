import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { WorkerApp } from "./app";
import { createDefaultCommandRegistry } from "./commands/registry";
import { createDefaultEventRegistry } from "./events/registry";
import { createDefaultJobRegistry } from "./jobs/registry";
import { nowInstant, toEpochSeconds } from "./lib/time";
import { SlackRequestVerifier } from "./slack/verifier";

const createTestApp = () => {
  const jobRegistry = createDefaultJobRegistry();
  const commandRegistry = createDefaultCommandRegistry(jobRegistry);
  const mockFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === "catalog.gamepass.com") {
      return new Response(
        JSON.stringify([
          { siglId: "3fdd7f57-7092-4b65-bd40-5a9dac1b2b84", title: "Recently added" },
          { id: "MOCKGAME01" },
        ]),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    return new Response(
      JSON.stringify({
        Products: [
          {
            ProductId: "MOCKGAME01",
            LocalizedProperties: [{ ProductTitle: "Mock PC Game" }],
          },
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      },
    );
  };
  return new WorkerApp({
    jobRegistry,
    commandRegistry,
    eventRegistry: createDefaultEventRegistry(),
    fetchFn: mockFetch,
  }).handler;
};

describe("WorkerApp HTTP endpoints", () => {
  const app = createTestApp();

  it("returns worker metadata from GET /health", async () => {
    const res = await app.request("/health", {}, env);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      ok: boolean;
      env: string;
      region: string;
      timeZone: string;
      jobs: string[];
    };

    expect(body).toEqual({
      ok: true,
      env: "dev",
      region: "FI",
      timeZone: "Europe/Helsinki",
      jobs: ["gamepass", "epic"],
    });
  });

  it("rejects unsigned POST /slack/commands with 401 and handles signed /dev-si status", async () => {
    const unsigned = await app.request(
      "/slack/commands",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "command=%2Fsi&text=status",
      },
      env,
    );
    expect(unsigned.status).toBe(401);

    const verifier = new SlackRequestVerifier({
      signingSecret: env.SLACK_SIGNING_SECRET,
      maxDriftSeconds: 300,
    });
    const timestamp = String(toEpochSeconds(nowInstant()));
    const rawBody = new URLSearchParams({
      command: "/dev-si",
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
    expect(body.text).toContain("SI-daddarin (dev) tila");
  });

  it("requires a valid bearer token on POST /dev/jobs/:id", async () => {
    const unauthorized = await app.request("/dev/jobs/gamepass", { method: "POST" }, env);
    expect(unauthorized.status).toBe(401);

    const wrongToken = await app.request(
      "/dev/jobs/gamepass",
      {
        method: "POST",
        headers: { Authorization: "Bearer wrong-token" },
      },
      env,
    );
    expect(wrongToken.status).toBe(401);
  });

  it("executes a known job via POST /dev/jobs/:id in dev", async () => {
    const token = env.DEV_ADMIN_TOKEN;
    expect(token).toBeDefined();

    const res = await app.request(
      "/dev/jobs/gamepass?seed=true",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      env,
    );
    expect(res.status).toBe(200);

    const outcome = (await res.json()) as { jobId: string; status: string };
    expect(outcome.jobId).toBe("gamepass");
    expect(outcome.status).toBe("success");
  });

  it("rejects invalid seed values, unknown jobs, and disables /dev/jobs/:id in prod", async () => {
    const token = env.DEV_ADMIN_TOKEN;
    expect(token).toBeDefined();

    const badSeed = await app.request(
      "/dev/jobs/gamepass?seed=maybe",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      env,
    );
    expect(badSeed.status).toBe(400);

    const unknown = await app.request(
      "/dev/jobs/does-not-exist",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      env,
    );
    expect(unknown.status).toBe(404);

    const prodRes = await app.request(
      "/dev/jobs/gamepass",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      {
        ...env,
        APP_ENV: "prod",
        CHANNELS: {
          gamepass: "C0000000GP1",
          epic: "C0000000EP1",
          alert: "C0000000AL1",
        },
      },
    );
    expect(prodRes.status).toBe(404);
  });
});

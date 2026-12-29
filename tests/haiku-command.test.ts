import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { WorkerApp } from "../src/app";
import { createDefaultCommandRegistry } from "../src/commands/registry";
import { createDefaultEventRegistry } from "../src/events/registry";
import { createDefaultJobRegistry } from "../src/jobs/registry";
import { nowInstant, toEpochSeconds } from "../src/lib/time";
import { SlackRequestVerifier } from "../src/slack/verifier";

interface RecordedResponseUrlPayload {
  readonly response_type?: string;
  readonly text: string;
  readonly blocks?: readonly unknown[];
}

const createSignedCommandRequest = async (params: {
  readonly command: string;
  readonly text: string;
}): Promise<Request> => {
  const verifier = new SlackRequestVerifier({
    signingSecret: env.SLACK_SIGNING_SECRET,
    maxDriftSeconds: 300,
  });
  const timestamp = String(toEpochSeconds(nowInstant()));
  const rawBody = new URLSearchParams({
    command: params.command,
    text: params.text,
    user_id: "U123456",
    user_name: "tester",
    channel_id: "C0000000DEV",
    response_url: "https://hooks.slack.com/commands/T000/B000/HAIKU",
  }).toString();
  const signature = await verifier.computeSignature(timestamp, rawBody);

  return new Request("https://worker.test/slack/commands", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": signature,
    },
    body: rawBody,
  });
};

const createExecutionContextHarness = (): {
  readonly ctx: ExecutionContext;
  readonly flush: () => Promise<void>;
} => {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => {},
    props: {},
  } as ExecutionContext;

  return {
    ctx,
    flush: async () => {
      await Promise.all(pending);
    },
  };
};

const createTestApp = (recordedPayloads: RecordedResponseUrlPayload[]): WorkerApp["handler"] => {
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://hooks.slack.com/commands/T000/B000/HAIKU") {
      recordedPayloads.push(JSON.parse(String(init?.body ?? "{}")) as RecordedResponseUrlPayload);
      return new Response("ok", { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const jobRegistry = createDefaultJobRegistry();
  return new WorkerApp({
    jobRegistry,
    commandRegistry: createDefaultCommandRegistry(jobRegistry),
    eventRegistry: createDefaultEventRegistry(),
    fetchFn,
  }).handler;
};

describe("/si haiku slash command", () => {
  it("acknowledges immediately and posts a Finnish haiku in_channel via response_url", async () => {
    const recorded: RecordedResponseUrlPayload[] = [];
    const app = createTestApp(recorded);
    const harness = createExecutionContextHarness();
    const mockAiRun = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: "Löyly nousee taas\nkoivu tuoksuu iltaan päin\njärvi tyyntyy jo",
          },
        },
      ],
    });
    const mockAi = { run: mockAiRun } as unknown as Ai;

    const request = await createSignedCommandRequest({
      command: "/dev-si",
      text: "haiku kesäinen sauna",
    });

    const response = await app.fetch(
      request,
      { ...env, AI: mockAi, DRY_RUN: "false" },
      harness.ctx,
    );
    expect(response.status).toBe(200);
    const ack = (await response.json()) as { response_type: string; text: string };
    expect(ack.response_type).toBe("ephemeral");
    expect(ack.text).toContain("kesäinen sauna");

    await harness.flush();

    expect(mockAiRun).toHaveBeenCalledTimes(1);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      response_type: "in_channel",
      text: 'Haiku aiheesta "kesäinen sauna":\nLöyly nousee taas\nkoivu tuoksuu iltaan päin\njärvi tyyntyy jo',
    });
    expect(recorded[0]?.blocks).toHaveLength(2);
    expect(recorded[0]?.blocks?.[1]).toMatchObject({
      type: "context",
      elements: [{ text: "Aihe: kesäinen sauna · Pyytäjä: <@U123456>" }],
    });
  });

  it("reports ephemeral error via response_url when Workers AI fails", async () => {
    const recorded: RecordedResponseUrlPayload[] = [];
    const app = createTestApp(recorded);
    const harness = createExecutionContextHarness();
    const mockAi = {
      run: vi.fn().mockRejectedValue(new Error("AI upstream timeout")),
    } as unknown as Ai;

    const request = await createSignedCommandRequest({
      command: "/dev-si",
      text: "haiku talvi",
    });

    const response = await app.fetch(
      request,
      { ...env, AI: mockAi, DRY_RUN: "false" },
      harness.ctx,
    );
    expect(response.status).toBe(200);
    await harness.flush();

    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.response_type).toBe("ephemeral");
    expect(recorded[0]?.text).toContain("epäonnistui");
  });

  it("returns usage hint when subject is missing, rejects overly long subjects, and lists haiku in /si help", async () => {
    const recorded: RecordedResponseUrlPayload[] = [];
    const app = createTestApp(recorded);

    const helpReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "help",
    });
    const helpRes = await app.fetch(helpReq, { ...env, DRY_RUN: "false" });
    const helpBody = (await helpRes.json()) as { text: string };
    expect(helpBody.text).toContain("/dev-si haiku <aihe>");

    const emptyReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "haiku",
    });
    const emptyRes = await app.fetch(emptyReq, { ...env, DRY_RUN: "false" });
    const emptyBody = (await emptyRes.json()) as { response_type: string; text: string };
    expect(emptyBody.response_type).toBe("ephemeral");
    expect(emptyBody.text).toContain("/dev-si haiku <aihe>");

    const tooLongReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: `haiku ${"a".repeat(201)}`,
    });
    const tooLongRes = await app.fetch(tooLongReq, { ...env, DRY_RUN: "false" });
    const tooLongBody = (await tooLongRes.json()) as { response_type: string; text: string };
    expect(tooLongBody.response_type).toBe("ephemeral");
    expect(tooLongBody.text).toContain("liian pitkä");
  });
});

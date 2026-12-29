import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { WorkerApp } from "../src/app";
import { pollPolls, pollVotes } from "../src/commands/poll/schema";
import { createDefaultCommandRegistry } from "../src/commands/registry";
import { createDb } from "../src/db/client";
import { createDefaultEventRegistry } from "../src/events/registry";
import { createDefaultJobRegistry } from "../src/jobs/registry";
import { nowInstant, toEpochSeconds } from "../src/lib/time";
import { SlackRequestVerifier } from "../src/slack/verifier";

interface RecordedSlackApiCall {
  readonly method: string;
  readonly body: {
    readonly text?: string;
    readonly blocks?: unknown;
  };
}

const createSignedRequest = async (
  path: string,
  params: Record<string, string>,
): Promise<Request> => {
  const verifier = new SlackRequestVerifier({
    signingSecret: env.SLACK_SIGNING_SECRET,
    maxDriftSeconds: 300,
  });
  const timestamp = String(toEpochSeconds(nowInstant()));
  const rawBody = new URLSearchParams(params).toString();
  const signature = await verifier.computeSignature(timestamp, rawBody);

  return new Request(`https://worker.test${path}`, {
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

const createTestHarness = () => {
  const calls: RecordedSlackApiCall[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith("https://slack.com/api/")) {
      const method = url.slice("https://slack.com/api/".length);
      const body = JSON.parse(String(init?.body ?? "{}")) as RecordedSlackApiCall["body"];
      calls.push({ method, body });
      const payload =
        method === "chat.postMessage" ? { ok: true, ts: "1700000000.000500" } : { ok: true };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const jobRegistry = createDefaultJobRegistry();
  const app = new WorkerApp({
    jobRegistry,
    commandRegistry: createDefaultCommandRegistry(jobRegistry),
    eventRegistry: createDefaultEventRegistry(),
    fetchFn,
  }).handler;

  return { app, calls };
};

const requireCall = (
  calls: readonly RecordedSlackApiCall[],
  index: number,
): RecordedSlackApiCall => {
  const call = calls[index];
  if (call === undefined) {
    throw new Error(`Expected Slack API call at index ${index}`);
  }
  return call;
};

const dispatchAction = async (
  app: WorkerApp["handler"],
  userId: string,
  actionId: string,
  value: string,
): Promise<Response> => {
  const harness = createExecutionContextHarness();
  const request = await createSignedRequest("/slack/interactions", {
    payload: JSON.stringify({
      type: "block_actions",
      user: { id: userId },
      channel: { id: "C_POLLS" },
      message: { ts: "1700000000.000500" },
      actions: [{ action_id: actionId, value }],
    }),
  });
  const response = await app.fetch(request, { ...env, DRY_RUN: "false" }, harness.ctx);
  await harness.flush();
  return response;
};

const extractPollId = (blocks: unknown): string => {
  const match = JSON.stringify(blocks).match(/"poll_vote:([^:"]+):0"/);
  const pollId = match?.[1];
  if (!pollId) {
    throw new Error("Expected poll_vote action_id in poll blocks");
  }
  return pollId;
};

describe("/si aanestys polls and /slack/interactions", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(pollVotes);
    await db.delete(pollPolls);
  });

  it("creates a poll, handles voting/switching, enforces creator-only close, and closes cleanly", async () => {
    const { app, calls } = createTestHarness();
    const createHarness = createExecutionContextHarness();
    const createReq = await createSignedRequest("/slack/commands", {
      command: "/dev-si",
      text: 'aanestys "Mitä pelataan?" "CS2" "Factorio"',
      user_id: "U_CREATOR",
      user_name: "creator",
      channel_id: "C_POLLS",
      response_url: "https://hooks.slack.com/commands/T000/B000/POLL",
    });

    const createRes = await app.fetch(createReq, { ...env, DRY_RUN: "false" }, createHarness.ctx);
    expect(createRes.status).toBe(200);
    await createHarness.flush();

    const postCall = requireCall(calls, 0);
    expect(postCall.method).toBe("chat.postMessage");
    const pollId = extractPollId(postCall.body.blocks);

    // Vote for option 0
    const vote0Res = await dispatchAction(app, "U_VOTER", `poll_vote:${pollId}:0`, "0");
    expect(vote0Res.status).toBe(200);
    const vote0Call = requireCall(calls, 1);
    expect(vote0Call.method).toBe("chat.update");
    expect(JSON.stringify(vote0Call.body.blocks)).toContain("100 % (1 ääni)");
    expect(JSON.stringify(vote0Call.body.blocks)).toContain("<@U_VOTER>");

    // Switch vote to option 1 (single-choice replaces option 0)
    await dispatchAction(app, "U_VOTER", `poll_vote:${pollId}:1`, "1");
    const vote1Call = requireCall(calls, 2);
    expect(vote1Call.method).toBe("chat.update");
    expect(JSON.stringify(vote1Call.body.blocks)).toContain("Ääniä yhteensä: 1");

    // Non-creator cannot close
    await dispatchAction(app, "U_VOTER", `poll_close:${pollId}`, pollId);
    const denyCall = requireCall(calls, 3);
    expect(denyCall.method).toBe("chat.postEphemeral");
    expect(String(denyCall.body.text)).toContain("Vain äänestyksen luoja");

    // Creator closes the poll
    await dispatchAction(app, "U_CREATOR", `poll_close:${pollId}`, pollId);
    const closeCall = requireCall(calls, 4);
    expect(closeCall.method).toBe("chat.update");
    expect(String(closeCall.body.text)).toContain("(suljettu)");
    expect(JSON.stringify(closeCall.body.blocks)).not.toContain("poll_vote:");
    expect(JSON.stringify(closeCall.body.blocks)).toContain("(Eniten ääniä)");
  });

  it("supports /si poll alias with --multi and returns usage error for invalid input", async () => {
    const { app, calls } = createTestHarness();

    const invalidReq = await createSignedRequest("/slack/commands", {
      command: "/dev-si",
      text: "aanestys",
      user_id: "U_CREATOR",
      user_name: "creator",
      channel_id: "C_POLLS",
      response_url: "https://hooks.slack.com/commands/T000/B000/POLL",
    });
    const invalidRes = await app.fetch(invalidReq, { ...env, DRY_RUN: "false" });
    const invalidBody = (await invalidRes.json()) as { response_type: string; text: string };
    expect(invalidBody.response_type).toBe("ephemeral");
    expect(invalidBody.text).toContain("/dev-si aanestys");

    const createHarness = createExecutionContextHarness();
    const multiReq = await createSignedRequest("/slack/commands", {
      command: "/dev-si",
      text: "poll --multi A | B | C",
      user_id: "U_CREATOR",
      user_name: "creator",
      channel_id: "C_POLLS",
      response_url: "https://hooks.slack.com/commands/T000/B000/POLL",
    });
    await app.fetch(multiReq, { ...env, DRY_RUN: "false" }, createHarness.ctx);
    await createHarness.flush();

    const postCall = requireCall(calls, 0);
    expect(postCall.method).toBe("chat.postMessage");
    expect(JSON.stringify(postCall.body.blocks)).toContain("Monivalinta");
  });
});

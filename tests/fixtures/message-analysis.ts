import { env } from "cloudflare:workers";
import { WorkerApp } from "../../src/app";
import { createDefaultCommandRegistry } from "../../src/commands/registry";
import { createDefaultEventRegistry } from "../../src/events/registry";
import { createDefaultJobRegistry } from "../../src/jobs/registry";
import { nowInstant, toEpochSeconds } from "../../src/lib/time";
import { SlackRequestVerifier } from "../../src/slack/verifier";

export interface RecordedPostMessage {
  readonly channel: string;
  readonly thread_ts?: string;
  readonly reply_broadcast?: boolean;
  readonly text: string;
}

export interface RecordedEphemeral {
  readonly channel: string;
  readonly user: string;
  readonly text: string;
}

export const VALID_AI_JSON = JSON.stringify({
  hateSpeech: { score: 0, reason: "Viestissä ei ole vihapuhetta." },
  homoeroticism: { score: 1, reason: "Sävy on neutraali." },
  masculinity: { score: 5, reason: "Kohtalaisia maskuliinisia elementtejä." },
  autismSpectrum: { score: 4, reason: "Tarkkaa yksityiskohtiin keskittymistä." },
  ableism: { score: 0, reason: "Ei viitteitä ableismista." },
});

export const createReactionPayload = (params: {
  readonly eventId: string;
  readonly user: string;
  readonly reaction: string;
  readonly channel: string;
  readonly ts: string;
}) => {
  return {
    type: "event_callback",
    event_id: params.eventId,
    event: {
      type: "reaction_added",
      user: params.user,
      reaction: params.reaction,
      item: { type: "message", channel: params.channel, ts: params.ts },
    },
  };
};

export const createSignedEventRequest = async (
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<Request> => {
  const verifier = new SlackRequestVerifier({
    signingSecret: env.SLACK_SIGNING_SECRET,
    maxDriftSeconds: 300,
  });
  const timestamp = String(toEpochSeconds(nowInstant()));
  const rawBody = JSON.stringify(body);
  const signature = await verifier.computeSignature(timestamp, rawBody);

  return new Request("https://worker.test/slack/events", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": signature,
      ...extraHeaders,
    },
    body: rawBody,
  });
};

export const createExecutionHarness = (): {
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

export const createEventTestApp = (params: {
  readonly messagesByTs: Readonly<Record<string, Record<string, unknown>>>;
  readonly postedMessages: RecordedPostMessage[];
  readonly postedEphemerals: RecordedEphemeral[];
}): WorkerApp["handler"] => {
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/conversations.history") {
      const ts = url.searchParams.get("latest") ?? "";
      const message = params.messagesByTs[ts];
      return new Response(JSON.stringify({ ok: true, messages: message ? [message] : [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.hostname === "files.slack.com") {
      return new Response(new Uint8Array([137, 80, 78, 71, 13, 10]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }
    if (url.pathname === "/api/chat.postMessage") {
      params.postedMessages.push(JSON.parse(String(init?.body ?? "{}")) as RecordedPostMessage);
      return new Response(JSON.stringify({ ok: true, ts: "1700000099.000001" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.pathname === "/api/chat.postEphemeral") {
      params.postedEphemerals.push(JSON.parse(String(init?.body ?? "{}")) as RecordedEphemeral);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch URL: ${url.toString()}`);
  };

  const jobRegistry = createDefaultJobRegistry();
  return new WorkerApp({
    jobRegistry,
    commandRegistry: createDefaultCommandRegistry(jobRegistry),
    eventRegistry: createDefaultEventRegistry(),
    fetchFn,
  }).handler;
};

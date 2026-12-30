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

export const INTAKE_CATEGORIES_ONLY_RESPONSE = {
  choices: [
    {
      finish_reason: "stop",
      message: {
        content: JSON.stringify({
          categories: ["autismSpectrum", "masculinity"],
          summaryClaim: null,
          isImplicit: false,
          subClaims: [],
        }),
      },
    },
  ],
};

export const AGENTIC_CLAIM_FLOW_RESPONSES = [
  {
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            categories: ["disinformation", "ragebait"],
            summaryClaim: "Suomi liittyi Euroopan unioniin vuonna 1998.",
            isImplicit: true,
            subClaims: [
              {
                proposition: "Suomi liittyi Euroopan unioniin vuonna 1998.",
                kind: "implicit",
                operationalization: null,
              },
            ],
          }),
        },
      },
    ],
  },
  {
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          content: null,
          tool_calls: [
            {
              id: "tc_1",
              type: "function",
              function: {
                name: "read_wikipedia_article",
                arguments: JSON.stringify({ title: "Suomi", language: "fi" }),
              },
            },
            {
              id: "tc_2",
              type: "function",
              function: {
                name: "search_wikidata",
                arguments: JSON.stringify({ query: "Suomi" }),
              },
            },
          ],
        },
      },
    ],
  },
  {
    choices: [{ finish_reason: "stop", message: { content: "Todisteet kerätty." } }],
  },
  {
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: JSON.stringify({
            verdict: "harhaanjohtava",
            explanation: "Suomi liittyi Euroopan unioniin vuonna 1995, ei 1998.",
            usedUrls: ["https://fi.wikipedia.org/wiki/Suomi", "https://www.wikidata.org/wiki/Q33"],
          }),
        },
      },
    ],
  },
] as const;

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

const handleEvidenceSourceMock = (url: URL): Response | null => {
  if (url.hostname.endsWith(".wikipedia.org")) {
    if (url.searchParams.get("list") === "search") {
      return jsonResponse({
        query: { search: [{ title: "Suomi", snippet: "Suomi liittyi EU:hun 1995." }] },
      });
    }
    return jsonResponse({
      query: {
        pages: {
          "42": {
            pageid: 42,
            title: "Suomi",
            extract: "Suomi liittyi Euroopan unioniin vuonna 1995.",
            fullurl: "https://fi.wikipedia.org/wiki/Suomi",
          },
        },
      },
    });
  }
  if (url.hostname === "www.wikidata.org") {
    return jsonResponse({
      search: [{ id: "Q33", label: "Suomi", description: "valtio Pohjois-Euroopassa" }],
    });
  }
  if (url.hostname === "api.crossref.org") {
    return jsonResponse({
      message: {
        items: [
          {
            DOI: "10.1000/eu-study",
            title: ["Finland EU Accession"],
            "container-title": ["European Studies"],
            published: { "date-parts": [[2020]] },
          },
        ],
      },
    });
  }
  return null;
};

const jsonResponse = (body: unknown): Response => {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

export const createEventTestApp = (params: {
  readonly messagesByTs: Readonly<Record<string, Record<string, unknown>>>;
  readonly historyByLatestTs?: Readonly<Record<string, readonly Record<string, unknown>[]>>;
  readonly postedMessages: RecordedPostMessage[];
  readonly postedEphemerals: RecordedEphemeral[];
}): WorkerApp["handler"] => {
  const slackRoutes: Record<string, (url: URL, init?: RequestInit) => Response> = {
    "/api/conversations.history": (url) => {
      const ts = url.searchParams.get("latest") ?? "";
      const history = params.historyByLatestTs?.[ts];
      if (history) {
        return jsonResponse({ ok: true, messages: history });
      }
      const message = params.messagesByTs[ts];
      return jsonResponse({ ok: true, messages: message ? [message] : [] });
    },
    "/api/chat.getPermalink": (url) => {
      const ch = url.searchParams.get("channel") ?? "C0";
      const ts = (url.searchParams.get("message_ts") ?? "0").replace(".", "");
      return jsonResponse({
        ok: true,
        permalink: `https://apinasaari.slack.com/archives/${ch}/p${ts}`,
      });
    },
    "/api/chat.postMessage": (_url, init) => {
      params.postedMessages.push(JSON.parse(String(init?.body ?? "{}")) as RecordedPostMessage);
      return jsonResponse({ ok: true, ts: "1700000099.000001" });
    },
    "/api/chat.postEphemeral": (_url, init) => {
      params.postedEphemerals.push(JSON.parse(String(init?.body ?? "{}")) as RecordedEphemeral);
      return jsonResponse({ ok: true });
    },
  };

  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const evidenceResponse = handleEvidenceSourceMock(url);
    if (evidenceResponse) {
      return evidenceResponse;
    }
    if (url.hostname === "files.slack.com") {
      return new Response(new Uint8Array([137, 80, 78, 71, 13, 10]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }
    const handler = slackRoutes[url.pathname];
    if (handler) {
      return handler(url, init);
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

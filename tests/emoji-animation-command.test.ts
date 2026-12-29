import { env } from "cloudflare:workers";
import { Animation, Image } from "imagescript";
import { describe, expect, it } from "vitest";
import { WorkerApp } from "../src/app";
import { createDefaultCommandRegistry } from "../src/commands/registry";
import { createDefaultEventRegistry } from "../src/events/registry";
import { createDefaultJobRegistry } from "../src/jobs/registry";
import { nowInstant, toEpochSeconds } from "../src/lib/time";
import { SlackRequestVerifier } from "../src/slack/verifier";

interface SlackMockState {
  readonly uploadUrlBodies: string[];
  readonly completePayloads: {
    readonly channel_id: string;
    readonly files: unknown;
    readonly initial_comment?: string;
  }[];
  readonly responseUrlTexts: string[];
  uploadedBytes: Uint8Array | undefined;
}

interface SlackMockOptions {
  readonly emojiMap: Record<string, string>;
  readonly imageBytes?: Uint8Array;
  readonly rejectChannelId?: string;
}

const jsonResponse = (body: unknown): Response => {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const createSlackMockFetch = (
  options: SlackMockOptions,
): { readonly fetchFn: typeof fetch; readonly state: SlackMockState } => {
  const state: SlackMockState = {
    uploadUrlBodies: [],
    completePayloads: [],
    responseUrlTexts: [],
    uploadedBytes: undefined,
  };

  const routes: Record<string, (init?: RequestInit) => Response> = {
    "https://slack.com/api/emoji.list": () => jsonResponse({ ok: true, emoji: options.emojiMap }),
    "https://slack.com/api/files.getUploadURLExternal": (init) => {
      state.uploadUrlBodies.push(String(init?.body ?? ""));
      return jsonResponse({
        ok: true,
        upload_url: "https://files.slack.com/upload/v1/test-upload",
        file_id: "F999GIF",
      });
    },
    "https://files.slack.com/upload/v1/test-upload": (init) => {
      state.uploadedBytes = init?.body instanceof Uint8Array ? init.body : undefined;
      return new Response("OK", { status: 200 });
    },
    "https://slack.com/api/files.completeUploadExternal": (init) => {
      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        channel_id: string;
        files: unknown;
        initial_comment?: string;
      };
      state.completePayloads.push(payload);
      if (options.rejectChannelId && payload.channel_id === options.rejectChannelId) {
        return jsonResponse({ ok: false, error: "not_in_channel" });
      }
      return jsonResponse({ ok: true });
    },
    "https://slack.com/api/conversations.open": () => {
      return jsonResponse({ ok: true, channel: { id: "D_USER_DM" } });
    },
    "https://hooks.slack.com/commands/T000/B000/XXX": (init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { text: string };
      state.responseUrlTexts.push(body.text);
      return new Response("ok", { status: 200 });
    },
  };

  const fetchFn: typeof fetch = async (input, init) => {
    const url = String(input);
    const handler = routes[url];
    if (handler !== undefined) {
      return handler(init);
    }
    if (url.startsWith("https://emoji.slack-edge.com/") && options.imageBytes !== undefined) {
      return new Response(options.imageBytes, { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  return { fetchFn, state };
};

const createSignedCommandRequest = async (params: {
  readonly command: string;
  readonly text: string;
  readonly channelId?: string;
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
    channel_id: params.channelId ?? "C0000000DEV",
    response_url: "https://hooks.slack.com/commands/T000/B000/XXX",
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

const createTestApp = (fetchFn: typeof fetch) => {
  const jobRegistry = createDefaultJobRegistry();
  return new WorkerApp({
    jobRegistry,
    commandRegistry: createDefaultCommandRegistry(jobRegistry),
    eventRegistry: createDefaultEventRegistry(),
    fetchFn,
  }).handler;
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

describe("/si emoji animation slash commands", () => {
  it("acknowledges immediately and uploads a bouncing GIF for /si pomputin", async () => {
    const samplePng = await new Image(48, 64).fill(0xffcc00ff).encodePNG();
    const { fetchFn, state } = createSlackMockFetch({
      emojiMap: {
        party: "https://emoji.slack-edge.com/T123/party/hash.png",
        party_alias: "alias:party",
      },
      imageBytes: samplePng,
    });

    const app = createTestApp(fetchFn);
    const harness = createExecutionContextHarness();
    const request = await createSignedCommandRequest({
      command: "/dev-si",
      text: "pomputin :party_alias:",
    });

    const response = await app.fetch(request, { ...env, DRY_RUN: "false" }, harness.ctx);
    expect(response.status).toBe(200);
    const ack = (await response.json()) as { response_type: string; text: string };
    expect(ack.response_type).toBe("ephemeral");
    expect(ack.text).toContain(":party_alias:");

    await harness.flush();

    expect(state.uploadedBytes).toBeDefined();
    expect(new TextDecoder().decode(state.uploadedBytes?.subarray(0, 6))).toBe("GIF89a");
    expect(state.uploadUrlBodies[0]).toContain("filename=party_alias_pomppu.gif");
    expect(state.completePayloads[0]).toMatchObject({
      channel_id: "C0000000DEV",
      files: [{ id: "F999GIF", title: "Pomppiva party_alias" }],
    });
  });

  it("acknowledges immediately and uploads a vince-approksimoitu GIF for /si vince", async () => {
    const samplePng = await new Image(64, 48).fill(0x3366ffff).encodePNG();
    const { fetchFn, state } = createSlackMockFetch({
      emojiMap: {
        spede: "https://emoji.slack-edge.com/T123/spede/hash.png",
      },
      imageBytes: samplePng,
    });

    const app = createTestApp(fetchFn);
    const harness = createExecutionContextHarness();
    const request = await createSignedCommandRequest({
      command: "/dev-si",
      text: "vince :spede:",
    });

    const response = await app.fetch(request, { ...env, DRY_RUN: "false" }, harness.ctx);
    expect(response.status).toBe(200);
    const ack = (await response.json()) as { response_type: string; text: string };
    expect(ack.response_type).toBe("ephemeral");
    expect(ack.text).toContain("Vince-approksimoitua");
    expect(ack.text).toContain(":spede:");

    await harness.flush();

    expect(state.uploadedBytes).toBeDefined();
    if (state.uploadedBytes) {
      const decoded = await Animation.decode(state.uploadedBytes);
      expect(decoded.width).toBe(128);
      expect(decoded.height).toBe(128);
      expect(decoded.length).toBe(14);
      expect(decoded.frames[0]?.duration).toBe(1200);
    }
    expect(state.uploadUrlBodies[0]).toContain("filename=spede_vince.gif");
    expect(state.completePayloads[0]).toMatchObject({
      channel_id: "C0000000DEV",
      files: [{ id: "F999GIF", title: "Vince-approksimoitu spede" }],
    });
    expect(state.completePayloads[0]?.initial_comment).toContain("Vince-approksimoitu versio");
  });

  it("falls back to DM upload when the bot is not in the invoking channel", async () => {
    const samplePng = await new Image(40, 40).fill(0x22cc88ff).encodePNG();
    const { fetchFn, state } = createSlackMockFetch({
      emojiMap: { frog: "https://emoji.slack-edge.com/T123/frog/hash.png" },
      imageBytes: samplePng,
      rejectChannelId: "C_PRIVATE",
    });

    const app = createTestApp(fetchFn);
    const harness = createExecutionContextHarness();
    const request = await createSignedCommandRequest({
      command: "/dev-si",
      text: "pomputin frog",
      channelId: "C_PRIVATE",
    });

    const response = await app.fetch(request, { ...env, DRY_RUN: "false" }, harness.ctx);
    expect(response.status).toBe(200);
    await harness.flush();

    expect(state.completePayloads.map((p) => p.channel_id)).toEqual(["C_PRIVATE", "D_USER_DM"]);
    expect(state.responseUrlTexts[0]).toContain("yksityisviestillä");
  });

  it("returns usage hints, lists both effects in /si help, and reports unknown emojis via response_url", async () => {
    const { fetchFn, state } = createSlackMockFetch({ emojiMap: {} });
    const app = createTestApp(fetchFn);

    const helpReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "help",
    });
    const helpRes = await app.fetch(helpReq, { ...env, DRY_RUN: "false" });
    const helpBody = (await helpRes.json()) as { text: string };
    expect(helpBody.text).toContain("/dev-si pomputin :emoji:");
    expect(helpBody.text).toContain("/dev-si vince :emoji:");
    expect(helpBody.text).toContain("/dev-si partytin :emoji:");
    expect(helpBody.text).toContain("/dev-si liipaistuminen :emoji:");

    const missingPomputinReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "pomputin",
    });
    const missingPomputinRes = await app.fetch(missingPomputinReq, { ...env, DRY_RUN: "false" });
    const missingPomputinBody = (await missingPomputinRes.json()) as { text: string };
    expect(missingPomputinBody.text).toContain("/dev-si pomputin :emoji:");

    const missingVinceReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "vince",
    });
    const missingVinceRes = await app.fetch(missingVinceReq, { ...env, DRY_RUN: "false" });
    const missingVinceBody = (await missingVinceRes.json()) as { text: string };
    expect(missingVinceBody.text).toContain("/dev-si vince :emoji:");

    const harness = createExecutionContextHarness();
    const unknownReq = await createSignedCommandRequest({
      command: "/dev-si",
      text: "vince :does_not_exist:",
    });
    const unknownRes = await app.fetch(unknownReq, { ...env, DRY_RUN: "false" }, harness.ctx);
    expect(unknownRes.status).toBe(200);
    await harness.flush();

    expect(state.responseUrlTexts[0]).toContain(":does_not_exist:");
  });
});

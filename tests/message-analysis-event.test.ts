import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import {
  createEventTestApp,
  createExecutionHarness,
  createReactionPayload,
  createSignedEventRequest,
  type RecordedEphemeral,
  type RecordedPostMessage,
  VALID_AI_JSON,
} from "./fixtures/message-analysis";

describe("POST /slack/events reaction-triggered message analysis", () => {
  it("handles url_verification challenges and rejects unsigned requests", async () => {
    const app = createEventTestApp({ messagesByTs: {}, postedMessages: [], postedEphemerals: [] });

    const unsigned = await app.fetch(
      new Request("https://worker.test/slack/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "url_verification", challenge: "abc123" }),
      }),
      { ...env, DRY_RUN: "false" },
    );
    expect(unsigned.status).toBe(401);

    const signed = await createSignedEventRequest({
      type: "url_verification",
      challenge: "challenge-token-xyz",
    });
    const res = await app.fetch(signed, { ...env, DRY_RUN: "false" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: "challenge-token-xyz" });
  });

  it("analyzes image + text messages in a thread once and ignores duplicate reactions", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const postedEphemerals: RecordedEphemeral[] = [];
    const ts = "1700000100.000100";
    const app = createEventTestApp({
      messagesByTs: {
        [ts]: {
          ts,
          text: "Kuvan saateteksti",
          files: [
            {
              id: "F1",
              mimetype: "image/png",
              thumb_1024: "https://files.slack.com/files-tmb/T1/photo_1024.png",
            },
          ],
        },
      },
      postedMessages,
      postedEphemerals,
    });
    const mockAiRun = vi.fn().mockResolvedValue({
      choices: [{ message: { content: VALID_AI_JSON } }],
    });
    const mockAi = { run: mockAiRun } as unknown as Ai;

    const h1 = createExecutionHarness();
    const res1 = await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "Ev1",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_IMG",
          ts,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      h1.ctx,
    );
    expect(res1.status).toBe(200);
    await h1.flush();

    expect(mockAiRun).toHaveBeenCalledTimes(1);
    expect(postedMessages).toHaveLength(1);
    expect(postedMessages[0]?.thread_ts).toBe(ts);
    expect(postedMessages[0]?.reply_broadcast).toBe(true);
    expect(postedMessages[0]?.text).toContain("Viestianalyysiraportti");
    expect(postedMessages[0]?.text).toContain("Ableismi-indeksi: 0/10");

    const h2 = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "Ev2",
          user: "U2",
          reaction: "si-daddari",
          channel: "C_IMG",
          ts,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      h2.ctx,
    );
    await h2.flush();
    expect(mockAiRun).toHaveBeenCalledTimes(1);
    expect(postedMessages).toHaveLength(1);
    expect(postedEphemerals).toHaveLength(0);
  });

  it("analyzes text-only messages and ignores non-matching reactions or Slack retries", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const ts = "1700000200.000200";
    const app = createEventTestApp({
      messagesByTs: { [ts]: { ts, text: "Pelkkä tekstiviesti analysoitavaksi" } },
      postedMessages,
      postedEphemerals: [],
    });
    const mockAiRun = vi.fn().mockResolvedValue({
      choices: [{ message: { content: VALID_AI_JSON } }],
    });
    const mockAi = { run: mockAiRun } as unknown as Ai;

    const hOther = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvO",
          user: "U1",
          reaction: "thumbsup",
          channel: "C_TXT",
          ts,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hOther.ctx,
    );
    await hOther.flush();

    const hRetry = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvR",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_TXT",
          ts,
        }),
        { "x-slack-retry-num": "1" },
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hRetry.ctx,
    );
    await hRetry.flush();
    expect(mockAiRun).not.toHaveBeenCalled();

    const hValid = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvV",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_TXT",
          ts,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hValid.ctx,
    );
    await hValid.flush();
    expect(mockAiRun).toHaveBeenCalledTimes(1);
    expect(postedMessages).toHaveLength(1);
  });

  it("ignores reactions added to bot messages", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const botTs = "1700000250.000250";
    const app = createEventTestApp({
      messagesByTs: {
        [botTs]: {
          ts: botTs,
          bot_id: "B_SI_DADDARI",
          text: "Viestianalyysiraportti",
        },
      },
      postedMessages,
      postedEphemerals: [],
    });
    const mockAiRun = vi.fn();
    const mockAi = { run: mockAiRun } as unknown as Ai;

    const hBot = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvBot",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_BOT",
          ts: botTs,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hBot.ctx,
    );
    await hBot.flush();

    expect(mockAiRun).not.toHaveBeenCalled();
    expect(postedMessages).toHaveLength(0);
  });

  it("releases D1 claim and notifies reacting user ephemerally when AI fails, allowing retry", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const postedEphemerals: RecordedEphemeral[] = [];
    const ts = "1700000300.000300";
    const app = createEventTestApp({
      messagesByTs: { [ts]: { ts, text: "Viesti joka epäonnistuu ensin" } },
      postedMessages,
      postedEphemerals,
    });

    const payload = createReactionPayload({
      eventId: "EvF1",
      user: "U_FAIL",
      reaction: "si-daddari",
      channel: "C_RETRY",
      ts,
    });

    const h1 = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(payload),
      {
        ...env,
        AI: { run: vi.fn().mockRejectedValue(new Error("AI timeout")) } as unknown as Ai,
        DRY_RUN: "false",
      },
      h1.ctx,
    );
    await h1.flush();

    expect(postedMessages).toHaveLength(0);
    expect(postedEphemerals).toHaveLength(1);
    expect(postedEphemerals[0]?.user).toBe("U_FAIL");

    const h2 = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest({ ...payload, event_id: "EvF2" }),
      {
        ...env,
        AI: {
          run: vi.fn().mockResolvedValue({ choices: [{ message: { content: VALID_AI_JSON } }] }),
        } as unknown as Ai,
        DRY_RUN: "false",
      },
      h2.ctx,
    );
    await h2.flush();
    expect(postedMessages).toHaveLength(1);
  });
});

import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import {
  AGENTIC_CLAIM_FLOW_RESPONSES,
  createEventTestApp,
  createExecutionHarness,
  createReactionPayload,
  createSignedEventRequest,
  INTAKE_CATEGORIES_ONLY_RESPONSE,
  type RecordedEphemeral,
  type RecordedPostMessage,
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

  it("describes attached images, skips fact-check when no claims exist, posts to channel, and deduplicates", async () => {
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
              thumb_720: "https://files.slack.com/files-tmb/T1/photo_720.png",
            },
          ],
        },
      },
      postedMessages,
      postedEphemerals,
    });
    const mockAiRun = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            finish_reason: "stop",
            message: { content: "Kuvassa on punttisali ja meemiteksti." },
          },
        ],
      })
      .mockResolvedValueOnce(INTAKE_CATEGORIES_ONLY_RESPONSE);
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

    expect(mockAiRun).toHaveBeenCalledTimes(2);
    expect(mockAiRun.mock.calls[0]?.[0]).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(mockAiRun.mock.calls[1]?.[0]).toBe("@cf/openai/gpt-oss-120b");
    expect(postedMessages).toHaveLength(1);
    expect(postedMessages[0]?.thread_ts).toBeUndefined();
    expect(postedMessages[0]?.reply_broadcast).toBeUndefined();
    expect(postedMessages[0]?.text).toBe("Luokittelu: Autismikirjo, Maskuliinisuus");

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
    expect(mockAiRun).toHaveBeenCalledTimes(2);
    expect(postedMessages).toHaveLength(1);
    expect(postedEphemerals).toHaveLength(0);
  });

  it("includes bot context, runs agentic evidence tool calls, and posts one cohesive fact-check", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const ts = "1700000200.000200";
    const app = createEventTestApp({
      messagesByTs: {},
      historyByLatestTs: {
        [ts]: [
          { ts, user: "U_B", text: "Ei kun se oli vuonna 1998" },
          { ts: "1700000195.000100", bot_id: "B_SI", text: "Aiempi bottivastaus" },
          { ts: "1700000190.000100", user: "U_A", text: "Milloin Suomi liittyi EU:hun?" },
        ],
      },
      postedMessages,
      postedEphemerals: [],
    });
    let callIndex = 0;
    const mockAiRun = vi.fn().mockImplementation(async () => {
      const response = AGENTIC_CLAIM_FLOW_RESPONSES[callIndex];
      callIndex += 1;
      return response;
    });
    const mockAi = { run: mockAiRun } as unknown as Ai;

    const hValid = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvClaim",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_CLAIM",
          ts,
        }),
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hValid.ctx,
    );
    await hValid.flush();

    expect(mockAiRun).toHaveBeenCalledTimes(4);
    const intakeInput = mockAiRun.mock.calls[0]?.[1] as {
      messages: Array<{ content: string }>;
    };
    expect(intakeInput.messages[1]?.content).toContain(
      "Osallistuja A: Milloin Suomi liittyi EU:hun?",
    );
    expect(intakeInput.messages[1]?.content).toContain("Botti: Aiempi bottivastaus");

    expect(postedMessages).toHaveLength(1);
    expect(postedMessages[0]?.thread_ts).toBeUndefined();
    expect(postedMessages[0]?.text).toContain(
      "Faktantarkistus — Harhaanjohtava (Väite (implisiittinen):",
    );
    expect(postedMessages[0]?.text).toContain("https://fi.wikipedia.org/wiki/Suomi");
    expect(postedMessages[0]?.text).toContain("https://www.wikidata.org/wiki/Q33");
    expect(postedMessages[0]?.text).toContain("Luokittelu: Disinformaatio, Provokaatio");
  });

  it("ignores bot messages, non-matching reactions, and Slack retries", async () => {
    const postedMessages: RecordedPostMessage[] = [];
    const botTs = "1700000250.000250";
    const app = createEventTestApp({
      messagesByTs: {
        [botTs]: { ts: botTs, bot_id: "B_SI_DADDARI", text: "Luokittelu: Satiiri" },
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

    const hRetry = createExecutionHarness();
    await app.fetch(
      await createSignedEventRequest(
        createReactionPayload({
          eventId: "EvRetry",
          user: "U1",
          reaction: "si-daddari",
          channel: "C_BOT",
          ts: botTs,
        }),
        { "x-slack-retry-num": "1" },
      ),
      { ...env, AI: mockAi, DRY_RUN: "false" },
      hRetry.ctx,
    );
    await hRetry.flush();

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
        AI: { run: vi.fn().mockResolvedValue(INTAKE_CATEGORIES_ONLY_RESPONSE) } as unknown as Ai,
        DRY_RUN: "false",
      },
      h2.ctx,
    );
    await h2.flush();
    expect(postedMessages).toHaveLength(1);
  });
});

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createDb } from "../../db/client";
import { MessageAnalysisStore } from "./store";

describe("MessageAnalysisStore", () => {
  it("claims messages once, ignores duplicates, and allows retry after releaseClaim", async () => {
    const db = createDb(env.DB);
    const store = new MessageAnalysisStore(db);

    const firstClaim = await store.tryClaim({
      channelId: "C_STORE_TEST",
      messageTs: "1700000001.000100",
      triggerUserId: "U1",
      triggerReaction: "si-daddari",
      createdAt: "2026-12-29T18:00:00Z",
    });
    expect(firstClaim).toBe(true);

    const duplicateClaim = await store.tryClaim({
      channelId: "C_STORE_TEST",
      messageTs: "1700000001.000100",
      triggerUserId: "U2",
      triggerReaction: "si-daddari",
      createdAt: "2026-12-29T18:00:05Z",
    });
    expect(duplicateClaim).toBe(false);

    await store.releaseClaim("C_STORE_TEST", "1700000001.000100");

    const retryClaim = await store.tryClaim({
      channelId: "C_STORE_TEST",
      messageTs: "1700000001.000100",
      triggerUserId: "U2",
      triggerReaction: "si-daddari",
      createdAt: "2026-12-29T18:00:10Z",
    });
    expect(retryClaim).toBe(true);

    await store.markCompleted("C_STORE_TEST", "1700000001.000100", "2026-12-29T18:00:12Z");

    const postCompleteClaim = await store.tryClaim({
      channelId: "C_STORE_TEST",
      messageTs: "1700000001.000100",
      triggerUserId: "U3",
      triggerReaction: "si-daddari",
      createdAt: "2026-12-29T18:05:00Z",
    });
    expect(postCompleteClaim).toBe(false);
  });

  it("reclaims stale processing rows older than 60 seconds after an aborted worker run", async () => {
    const db = createDb(env.DB);
    const store = new MessageAnalysisStore(db);

    expect(
      await store.tryClaim({
        channelId: "C_STALE_TEST",
        messageTs: "1700000002.000200",
        triggerUserId: "U1",
        triggerReaction: "si-daddari",
        createdAt: "2026-12-29T18:00:00.000Z",
      }),
    ).toBe(true);

    // Within 60s: still locked
    expect(
      await store.tryClaim({
        channelId: "C_STALE_TEST",
        messageTs: "1700000002.000200",
        triggerUserId: "U2",
        triggerReaction: "si-daddari",
        createdAt: "2026-12-29T18:00:30.000Z",
      }),
    ).toBe(false);

    // After 60s: stale processing row is reclaimed
    expect(
      await store.tryClaim({
        channelId: "C_STALE_TEST",
        messageTs: "1700000002.000200",
        triggerUserId: "U2",
        triggerReaction: "si-daddari",
        createdAt: "2026-12-29T18:01:05.000Z",
      }),
    ).toBe(true);
  });
});

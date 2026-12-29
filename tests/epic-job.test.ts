import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseRuntimeConfig } from "../src/config/env";
import { createDb } from "../src/db/client";
import { epicSeenOffers } from "../src/db/schema";
import { EpicJob } from "../src/jobs/epic/job";
import { PartialJobFailureError } from "../src/jobs/errors";
import { createLogger } from "../src/lib/logger";
import { instantFromIso } from "../src/lib/time";
import type { SlackMessagePayload } from "../src/slack/blocks";
import { SlackClient } from "../src/slack/client";

const makeEpicResponse = (elements: readonly Record<string, unknown>[]) => {
  return { data: { Catalog: { searchStore: { elements } } } };
};

const makePromo = (startDate: string, endDate: string) => {
  return {
    promotionalOffers: [
      { promotionalOffers: [{ startDate, endDate, discountSetting: { discountPercentage: 0 } }] },
    ],
  };
};

const weeklyOfferElement = (overrides: Record<string, unknown> = {}) => {
  return {
    id: "offer-hades",
    title: "Hades",
    description: "Defy the god of the dead as you hack and slash out of the Underworld.",
    productSlug: "hades/home",
    urlSlug: "hades-url",
    seller: { name: "Supergiant Games" },
    keyImages: [
      { type: "VaultClosed", url: "https://cdn.example.com/vault.jpg" },
      { type: "OfferImageTall", url: "https://cdn.example.com/hades-tall.jpg" },
    ],
    price: {
      totalPrice: { discountPrice: 0, originalPrice: 2499, fmtPrice: { originalPrice: "€24.99" } },
    },
    promotions: makePromo("2026-12-31T16:00:00.000Z", "2027-01-07T16:00:00.000Z"),
    catalogNs: { mappings: [{ pageSlug: "hades" }] },
    offerMappings: [],
    ...overrides,
  };
};

const mysteryOfferElement = (overrides: Record<string, unknown> = {}) => {
  return {
    id: "offer-alien",
    title: "Alien: Isolation",
    description: "Alien: Isolation",
    productSlug: "alien-isolation",
    urlSlug: "holidaysale-mysterygame13-2026",
    seller: { name: "Epic Dev Test Account" },
    keyImages: [
      { type: "VaultClosed", url: "https://cdn.example.com/vault.jpg" },
      { type: "OfferImageWide", url: "https://cdn.example.com/alien-wide.jpg" },
    ],
    price: {
      totalPrice: { discountPrice: 0, originalPrice: 0, fmtPrice: { originalPrice: "0" } },
    },
    promotions: makePromo("2026-12-28T16:00:00.000Z", "2026-12-29T16:00:00.000Z"),
    catalogNs: { mappings: [] },
    offerMappings: [],
    ...overrides,
  };
};

const createEpicHarness = (
  epicPayload: () => Record<string, unknown>,
  onSlackPost?: (payload: SlackMessagePayload, callIndex: number) => Response | undefined,
) => {
  const db = createDb(env.DB);
  const config = parseRuntimeConfig({ ...env, DRY_RUN: "false" });
  const logger = createLogger({ level: "silent", bindings: { component: "epic-test" } });
  const posted: SlackMessagePayload[] = [];
  let slackCalls = 0;

  const fetchFn: typeof fetch = vi.fn(async (input, init) => {
    if (String(input).startsWith("https://slack.com/api/chat.postMessage")) {
      slackCalls += 1;
      const payload = JSON.parse(String(init?.body)) as SlackMessagePayload;
      const custom = onSlackPost?.(payload, slackCalls);
      if (custom) {
        return custom;
      }
      posted.push(payload);
      return new Response(JSON.stringify({ ok: true, ts: `1700000000.000${slackCalls}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify(epicPayload()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const slack = new SlackClient({
    botToken: config.slack.botToken,
    iconEmoji: config.slack.iconEmoji,
    dryRun: false,
    fetchFn,
    logger,
  });

  let hasCompletedRun = false;

  return {
    db,
    posted,
    run: async (isoNow: string, seed = false) => {
      const result = await new EpicJob().run({
        db,
        slack,
        config,
        logger,
        channelId: config.channels.epic,
        now: instantFromIso(isoNow),
        seed,
        hasCompletedRun,
        fetchFn,
      });
      hasCompletedRun = true;
      return result;
    },
  };
};

describe("EpicJob", () => {
  beforeEach(async () => {
    await createDb(env.DB).delete(epicSeenOffers);
  });

  it("cold-start seeds active free offers silently and ignores upcoming/non-promo entries", async () => {
    const upcoming = weeklyOfferElement({
      id: "offer-upcoming",
      promotions: makePromo("2027-01-07T16:00:00.000Z", "2027-01-14T16:00:00.000Z"),
    });
    const freeToPlay = weeklyOfferElement({ id: "offer-f2p", promotions: null });
    const harness = createEpicHarness(() =>
      makeEpicResponse([mysteryOfferElement(), upcoming, freeToPlay]),
    );

    const result = await harness.run("2026-12-28T16:30:00Z");
    expect(result.itemsAnnounced).toBe(0);
    expect(result.metrics).toEqual({ activeCount: 1, seededCount: 1, coldStart: true });
    expect(harness.posted).toHaveLength(0);

    const rows = await harness.db.select().from(epicSeenOffers);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.offerId).toBe("offer-alien");
    expect(rows[0]?.announcedAt).toBeNull();

    // Deleting the sole seen offer after a completed run should announce it, not re-seed
    await harness.db.delete(epicSeenOffers);
    const reannounced = await harness.run("2026-12-28T17:30:00Z");
    expect(reannounced.itemsAnnounced).toBe(1);
    expect(harness.posted).toHaveLength(1);
    expect(harness.posted[0]?.text).toContain("Alien: Isolation");
  });

  it("announces weekly and mystery offers with improved Block Kit cards", async () => {
    let elements: Record<string, unknown>[] = [mysteryOfferElement()];
    const harness = createEpicHarness(() => makeEpicResponse(elements));
    await harness.run("2026-12-28T16:30:00Z");

    elements = [
      weeklyOfferElement(),
      mysteryOfferElement({
        id: "offer-mystery-2",
        title: "Celeste",
        description: "Celeste",
        productSlug: "celeste",
        promotions: makePromo("2026-12-31T16:00:00.000Z", "2027-01-01T16:00:00.000Z"),
      }),
    ];

    const announced = await harness.run("2026-12-31T16:05:00Z");
    expect(announced.itemsAnnounced).toBe(2);
    expect(announced.metrics).toEqual({ activeCount: 2, unseenCount: 2 });
    expect(harness.posted).toHaveLength(2);

    const [hadesMsg, celesteMsg] = harness.posted;
    expect(hadesMsg).toBeDefined();
    expect(celesteMsg).toBeDefined();
    const hadesBlocks = JSON.stringify(hadesMsg?.blocks);
    const celesteBlocks = JSON.stringify(celesteMsg?.blocks);

    expect(hadesMsg?.username).toBe("Ebin Store");
    expect(hadesMsg?.icon_emoji).toBe(":epic-games-bot:");
    expect(hadesBlocks).toContain("Voimassa 7.1. klo 18:00 asti");
    expect(hadesBlocks).toContain("~€24.99~ *ILMANEN*");
    expect(hadesBlocks).toContain("Supergiant Games");
    expect(hadesBlocks).toContain("https://store.epicgames.com/p/hades");
    expect(hadesBlocks).toContain("https://cdn.example.com/hades-tall.jpg");

    expect(celesteBlocks).not.toContain("Epic Dev Test Account");
    expect(celesteBlocks).not.toContain("~0~");
    expect(celesteBlocks).toContain("https://store.epicgames.com/p/celeste");
    expect(celesteBlocks).not.toContain("vault.jpg");
  });

  it("is idempotent on catch-up ticks and re-announces repeat promo windows", async () => {
    let elements: Record<string, unknown>[] = [mysteryOfferElement()];
    const harness = createEpicHarness(() => makeEpicResponse(elements));
    await harness.run("2026-12-28T16:30:00Z");

    elements = [weeklyOfferElement()];
    expect((await harness.run("2026-12-31T16:05:00Z")).itemsAnnounced).toBe(1);
    const repeat = await harness.run("2026-12-31T17:05:00Z");
    expect(repeat.itemsAnnounced).toBe(0);
    expect(repeat.metrics).toEqual({ activeCount: 1, unseenCount: 0 });

    elements = [
      weeklyOfferElement({
        promotions: makePromo("2027-06-03T15:00:00.000Z", "2027-06-10T15:00:00.000Z"),
      }),
    ];
    expect((await harness.run("2027-06-03T15:05:00Z")).itemsAnnounced).toBe(1);
    expect(harness.posted).toHaveLength(2);
  });

  it("isolates per-offer Slack failures so remaining offers post and failed ones retry next tick", async () => {
    let elements: Record<string, unknown>[] = [mysteryOfferElement()];
    let failFirstPost = true;
    const harness = createEpicHarness(
      () => makeEpicResponse(elements),
      (_payload, callIndex) => {
        if (failFirstPost && callIndex === 1) {
          return new Response(JSON.stringify({ ok: false, error: "invalid_blocks" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return undefined;
      },
    );

    await harness.run("2026-12-28T16:30:00Z");

    elements = [
      weeklyOfferElement({ id: "offer-1", title: "Game One" }),
      weeklyOfferElement({ id: "offer-2", title: "Game Two" }),
      weeklyOfferElement({ id: "offer-3", title: "Game Three" }),
    ];

    let thrown: unknown;
    try {
      await harness.run("2026-12-31T16:05:00Z");
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(PartialJobFailureError);
    if (thrown instanceof PartialJobFailureError) {
      expect(thrown.itemsAnnounced).toBe(2);
      expect(thrown.failedCount).toBe(1);
      expect(thrown.message).toContain("invalid_blocks");
    }
    expect(harness.posted).toHaveLength(2);
    expect(harness.posted[0]?.text).toContain("Game Two");
    expect(harness.posted[1]?.text).toContain("Game Three");

    failFirstPost = false;
    const retry = await harness.run("2026-12-31T17:05:00Z");
    expect(retry.itemsAnnounced).toBe(1);
    expect(harness.posted).toHaveLength(3);
    expect(harness.posted[2]?.text).toContain("Game One");
  });
});

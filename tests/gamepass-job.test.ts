import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseRuntimeConfig } from "../src/config/env";
import { createDb } from "../src/db/client";
import { gamepassSeenGames } from "../src/db/schema";
import { PartialJobFailureError } from "../src/jobs/errors";
import { GamepassJob } from "../src/jobs/gamepass/job";
import { createLogger } from "../src/lib/logger";
import { instantFromIso } from "../src/lib/time";
import type { SlackMessagePayload } from "../src/slack/blocks";
import { SlackClient } from "../src/slack/client";

const makeSiglResponse = (productIds: readonly string[]) => {
  return [
    { siglId: "3fdd7f57-7092-4b65-bd40-5a9dac1b2b84", title: "Recently added" },
    ...productIds.map((id) => ({ id })),
  ];
};

const makeDisplayProduct = (params: {
  readonly id: string;
  readonly title: string;
  readonly developer?: string;
  readonly publisher?: string;
  readonly shortDescription?: string;
  readonly productDescription?: string;
  readonly categories?: readonly string[];
  readonly images?: readonly { readonly ImagePurpose: string; readonly Uri: string }[];
}) => {
  return {
    ProductId: params.id,
    LocalizedProperties: [
      {
        ProductTitle: params.title,
        DeveloperName: params.developer ?? "",
        PublisherName: params.publisher ?? "Xbox Game Studios",
        ShortDescription: params.shortDescription ?? "",
        ProductDescription: params.productDescription ?? "Fallback full description.",
        Images: params.images ?? [],
      },
    ],
    Properties: {
      Categories: params.categories ?? [],
      Category: "Action & adventure",
    },
  };
};

const pickCatalogItems = (
  catalog: ReadonlyMap<string, Record<string, unknown>>,
  ids: readonly string[],
): Record<string, unknown>[] => {
  const results: Record<string, unknown>[] = [];
  for (const id of ids) {
    const item = catalog.get(id);
    if (item) {
      results.push(item);
    }
  }
  return results;
};

const createGamepassHarness = (
  getSiglIds: () => readonly string[],
  getProducts: (requestedIds: readonly string[]) => readonly Record<string, unknown>[],
  onSlackPost?: (payload: SlackMessagePayload, callIndex: number) => Response | undefined,
) => {
  const db = createDb(env.DB);
  const config = parseRuntimeConfig({ ...env, DRY_RUN: "false" });
  const logger = createLogger({ level: "silent", bindings: { component: "gamepass-test" } });
  const posted: SlackMessagePayload[] = [];
  const requestedCatalogBatches: string[][] = [];
  let siglCalls = 0;
  let slackCalls = 0;

  const fetchFn: typeof fetch = vi.fn(async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "slack.com") {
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

    if (url.hostname === "catalog.gamepass.com") {
      siglCalls += 1;
      return new Response(JSON.stringify(makeSiglResponse(getSiglIds())), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const bigIds = (url.searchParams.get("bigIds") ?? "").split(",").filter(Boolean);
    requestedCatalogBatches.push(bigIds);
    return new Response(JSON.stringify({ Products: getProducts(bigIds) }), {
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
    requestedCatalogBatches,
    getSiglCalls: () => siglCalls,
    run: async (isoNow: string, seed = false) => {
      const result = await new GamepassJob().run({
        db,
        slack,
        config,
        logger,
        channelId: config.channels.gamepass,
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

describe("GamepassJob", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(gamepassSeenGames);
  });

  it("cold-start seeds all PC recent IDs with resolved titles in batches", async () => {
    const initialIds = Array.from({ length: 25 }, (_, i) => `GAMEID${String(i).padStart(2, "0")}`);
    const catalog = new Map(
      initialIds.slice(0, 24).map((id) => [id, makeDisplayProduct({ id, title: `Title ${id}` })]),
    );
    const harness = createGamepassHarness(
      () => initialIds,
      (ids) => pickCatalogItems(catalog, ids),
    );

    const result = await harness.run("2026-12-29T07:00:00Z");
    expect(result.itemsAnnounced).toBe(0);
    expect(result.metrics).toEqual({ recentCount: 25, seededCount: 25, coldStart: true });
    expect(harness.getSiglCalls()).toBe(1);
    expect(harness.requestedCatalogBatches).toHaveLength(2);
    expect(harness.posted).toHaveLength(0);

    const rows = await harness.db.select().from(gamepassSeenGames);
    expect(rows).toHaveLength(25);
    expect(rows.every((row) => row.announcedAt === null)).toBe(true);
    const byId = new Map(rows.map((row) => [row.productId, row.title]));
    expect(byId.get("GAMEID00")).toBe("Title GAMEID00");
    expect(byId.get("GAMEID24")).toBeNull();
  });

  it("batches DisplayCatalog fetch for unseen PC titles and formats rich Block Kit cards", async () => {
    let siglIds = ["OLD1", "OLD2"];
    const catalog = new Map<string, Record<string, unknown>>([
      [
        "NEW1",
        makeDisplayProduct({
          id: "NEW1",
          title: "Balatro",
          developer: "LocalThunk",
          shortDescription: "The poker roguelike.",
          categories: ["Card & board", "Strategy"],
          images: [
            { ImagePurpose: "Poster", Uri: "//store-images.s-microsoft.com/poster.jpg" },
            { ImagePurpose: "BoxArt", Uri: "//store-images.s-microsoft.com/boxart.jpg" },
          ],
        }),
      ],
      [
        "NEW2",
        makeDisplayProduct({
          id: "NEW2",
          title: "Mystery Indie",
          developer: "",
          publisher: "Devolver Digital",
          shortDescription: "",
          productDescription: "A clever indie game with no cover art.",
          categories: [],
          images: [],
        }),
      ],
    ]);

    const harness = createGamepassHarness(
      () => siglIds,
      (ids) => pickCatalogItems(catalog, ids),
    );

    await harness.run("2026-12-29T07:00:00Z");
    expect(harness.posted).toHaveLength(0);

    siglIds = ["NEW1", "NEW2", "OLD1", "OLD2"];
    const result = await harness.run("2026-12-29T13:00:00Z");

    expect(result.itemsAnnounced).toBe(2);
    expect(result.metrics).toEqual({ recentCount: 4, unseenCount: 2, resolvedCount: 2 });
    expect(harness.requestedCatalogBatches).toEqual([
      ["OLD1", "OLD2"],
      ["NEW1", "NEW2"],
    ]);
    expect(harness.posted).toHaveLength(2);

    const balatroMsg = harness.posted[0];
    expect(balatroMsg?.username).toBe("Game Bass");
    expect(balatroMsg?.icon_emoji).toBe(":game-pass-bot:");
    expect(balatroMsg?.unfurl_links).toBe(false);
    expect(JSON.stringify(balatroMsg?.blocks)).toContain("Uusi peli PC Game Passissa");
    expect(JSON.stringify(balatroMsg?.blocks)).toContain("LocalThunk");
    expect(JSON.stringify(balatroMsg?.blocks)).toContain(":game_die: Card &amp; board, Strategy");
    expect(JSON.stringify(balatroMsg?.blocks)).toContain(
      "https://store-images.s-microsoft.com/boxart.jpg",
    );
    expect(JSON.stringify(balatroMsg?.blocks)).toContain(
      "https://www.xbox.com/fi-FI/games/store/_/NEW1",
    );

    const indieMsg = harness.posted[1];
    expect(JSON.stringify(indieMsg?.blocks)).toContain("Devolver Digital");
    expect(JSON.stringify(indieMsg?.blocks)).toContain("A clever indie game with no cover art.");
    expect(JSON.stringify(indieMsg?.blocks)).not.toContain('"accessory"');

    // Repeat run must not call DisplayCatalog or re-post
    const repeat = await harness.run("2026-12-29T19:00:00Z");
    expect(repeat.itemsAnnounced).toBe(0);
    expect(repeat.metrics).toEqual({ recentCount: 4, unseenCount: 0 });
    expect(harness.requestedCatalogBatches).toHaveLength(2);
    expect(harness.posted).toHaveLength(2);
  });

  it("isolates per-game Slack failures so healthy games post and failed ones retry next tick", async () => {
    let siglIds = ["SEED1"];
    let failFirstPost = true;
    const products = new Map<string, Record<string, unknown>>([
      ["G1", makeDisplayProduct({ id: "G1", title: "First Game" })],
      ["G2", makeDisplayProduct({ id: "G2", title: "Second Game" })],
      ["G3", makeDisplayProduct({ id: "G3", title: "Third Game" })],
    ]);

    const harness = createGamepassHarness(
      () => siglIds,
      (ids) => pickCatalogItems(products, ids),
      (_payload, callIndex) => {
        if (failFirstPost && callIndex === 1) {
          return new Response(JSON.stringify({ ok: false, error: "channel_not_found" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return undefined;
      },
    );

    await harness.run("2026-12-29T07:00:00Z", true);

    siglIds = ["G1", "G2", "G3", "SEED1"];
    let thrown: unknown;
    try {
      await harness.run("2026-12-29T13:00:00Z");
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(PartialJobFailureError);
    if (thrown instanceof PartialJobFailureError) {
      expect(thrown.itemsAnnounced).toBe(2);
      expect(thrown.failedCount).toBe(1);
      expect(thrown.message).toContain("channel_not_found");
    }
    expect(harness.posted).toHaveLength(2);
    expect(harness.posted[0]?.text).toContain("Second Game");
    expect(harness.posted[1]?.text).toContain("Third Game");

    failFirstPost = false;
    const retry = await harness.run("2026-12-29T19:00:00Z");
    expect(retry.itemsAnnounced).toBe(1);
    expect(harness.posted).toHaveLength(3);
    expect(harness.posted[2]?.text).toContain("First Game");
  });
});

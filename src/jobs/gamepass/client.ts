import { z } from "zod";
import { chunkArray } from "../../lib/array";
import { normalizeImageUrl } from "../../lib/text";

const GAMEPASS_SIGL_ENDPOINT = "https://catalog.gamepass.com/sigls/v2";
// Official PC Game Pass "Recently added" SIGL collection
const GAMEPASS_PC_RECENTLY_ADDED_SIGL_ID = "3fdd7f57-7092-4b65-bd40-5a9dac1b2b84";
const DISPLAY_CATALOG_ENDPOINT = "https://displaycatalog.mp.microsoft.com/v7.0/products";
const DISPLAY_CATALOG_MS_CV = "DGU1mcuYo0WMMp";
const DISPLAY_CATALOG_BATCH_SIZE = 20;

const PREFERRED_IMAGE_PURPOSES = [
  "BoxArt",
  "FeaturePromotionalSquareArt",
  "Poster",
  "TitledHeroArt",
  "SuperHeroArt",
  "BrandedKeyArt",
] as const;

const siglEntrySchema = z.object({
  siglId: z.string().optional(),
  id: z.string().optional(),
});

const siglResponseSchema = z.array(siglEntrySchema);

const displayCatalogImageSchema = z.object({
  ImagePurpose: z.string(),
  Uri: z.string(),
});

const displayCatalogProductSchema = z.object({
  ProductId: z.string().min(1),
  LocalizedProperties: z
    .array(
      z.object({
        ProductTitle: z.string().min(1),
        DeveloperName: z.string().nullish(),
        PublisherName: z.string().nullish(),
        ShortDescription: z.string().nullish(),
        ProductDescription: z.string().nullish(),
        Images: z.array(displayCatalogImageSchema).default([]),
      }),
    )
    .min(1),
  Properties: z
    .object({
      Categories: z.array(z.string()).nullish(),
      Category: z.string().nullish(),
    })
    .nullish(),
});

const displayCatalogResponseSchema = z.object({
  Products: z.array(displayCatalogProductSchema).default([]),
});

type DisplayCatalogProduct = z.infer<typeof displayCatalogProductSchema>;

export interface GamepassGame {
  readonly productId: string;
  readonly title: string;
  readonly developer: string | undefined;
  readonly description: string | undefined;
  readonly categories: readonly string[];
  readonly imageUrl: string | undefined;
  readonly storeUrl: string;
}

export class GamepassClient {
  private readonly fetchFn: typeof fetch;

  public constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn;
  }

  public async fetchRecentPcProductIds(market: string): Promise<string[]> {
    const url = new URL(GAMEPASS_SIGL_ENDPOINT);
    url.searchParams.set("id", GAMEPASS_PC_RECENTLY_ADDED_SIGL_ID);
    url.searchParams.set("language", "en-us");
    url.searchParams.set("market", market);

    const response = await this.fetchFn(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(`Game Pass SIGL API HTTP ${response.status}`);
    }

    const parsed = siglResponseSchema.parse(await response.json());
    const ids: string[] = [];
    const seen = new Set<string>();

    for (const entry of parsed) {
      if (entry.siglId !== undefined || !entry.id) {
        continue;
      }
      const trimmedId = entry.id.trim();
      if (trimmedId.length > 0 && !seen.has(trimmedId)) {
        seen.add(trimmedId);
        ids.push(trimmedId);
      }
    }

    return ids;
  }

  public async fetchProductDetails(
    productIds: readonly string[],
    market: string,
  ): Promise<GamepassGame[]> {
    if (productIds.length === 0) {
      return [];
    }

    const byId = new Map<string, GamepassGame>();
    for (const batch of chunkArray(productIds, DISPLAY_CATALOG_BATCH_SIZE)) {
      const products = await this.fetchProductBatch(batch, market);
      for (const product of products) {
        byId.set(product.productId, product);
      }
    }

    const ordered: GamepassGame[] = [];
    for (const productId of productIds) {
      const found = byId.get(productId);
      if (found) {
        ordered.push(found);
      }
    }

    return ordered;
  }

  private async fetchProductBatch(
    productIds: readonly string[],
    market: string,
  ): Promise<GamepassGame[]> {
    const url = new URL(DISPLAY_CATALOG_ENDPOINT);
    url.searchParams.set("bigIds", productIds.join(","));
    url.searchParams.set("market", market);
    url.searchParams.set("languages", "en-us");
    url.searchParams.set("MS-CV", DISPLAY_CATALOG_MS_CV);

    const response = await this.fetchFn(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(`Microsoft DisplayCatalog API HTTP ${response.status}`);
    }

    const parsed = displayCatalogResponseSchema.parse(await response.json());
    const games: GamepassGame[] = [];
    for (const product of parsed.Products) {
      const mapped = GamepassClient.mapDisplayCatalogProduct(product, market);
      if (mapped) {
        games.push(mapped);
      }
    }

    return games;
  }

  private static mapDisplayCatalogProduct(
    product: DisplayCatalogProduct,
    market: string,
  ): GamepassGame | undefined {
    const localized = product.LocalizedProperties[0];
    if (!localized) {
      return undefined;
    }

    return {
      productId: product.ProductId,
      title: localized.ProductTitle.trim(),
      developer: GamepassClient.resolveDeveloper(localized),
      description: GamepassClient.resolveDescription(localized),
      categories: GamepassClient.resolveCategories(product.Properties),
      imageUrl: GamepassClient.pickCoverImage(localized.Images),
      storeUrl: GamepassClient.buildStoreUrl(product.ProductId, market),
    };
  }

  private static pickCoverImage(
    images: DisplayCatalogProduct["LocalizedProperties"][number]["Images"],
  ): string | undefined {
    for (const purpose of PREFERRED_IMAGE_PURPOSES) {
      const match = images.find((image) => image.ImagePurpose === purpose);
      const normalized = normalizeImageUrl(match?.Uri);
      if (normalized) {
        return normalized;
      }
    }

    for (const image of images) {
      const normalized = normalizeImageUrl(image.Uri);
      if (normalized) {
        return normalized;
      }
    }

    return undefined;
  }

  private static resolveCategories(properties: DisplayCatalogProduct["Properties"]): string[] {
    const fromList = (properties?.Categories ?? [])
      .map((category) => category.trim())
      .filter((category) => category.length > 0);

    if (fromList.length > 0) {
      return [...new Set(fromList)];
    }

    const single = properties?.Category?.trim();
    if (single) {
      return [single];
    }

    return [];
  }

  private static resolveDeveloper(
    localized: DisplayCatalogProduct["LocalizedProperties"][number],
  ): string | undefined {
    const developer = localized.DeveloperName?.trim();
    if (developer) {
      return developer;
    }

    const publisher = localized.PublisherName?.trim();
    return publisher || undefined;
  }

  private static resolveDescription(
    localized: DisplayCatalogProduct["LocalizedProperties"][number],
  ): string | undefined {
    const shortDesc = localized.ShortDescription?.trim();
    if (shortDesc) {
      return shortDesc;
    }

    const fullDesc = localized.ProductDescription?.trim();
    return fullDesc || undefined;
  }

  private static buildStoreUrl(productId: string, market: string): string {
    const encodedId = encodeURIComponent(productId);
    if (market.toUpperCase() === "FI") {
      return `https://www.xbox.com/fi-FI/games/store/_/${encodedId}`;
    }

    return `https://www.xbox.com/en-US/games/store/_/${encodedId}`;
  }
}

import { z } from "zod";
import { normalizeImageUrl } from "../../lib/text";
import { instantFromIso } from "../../lib/time";

const EPIC_FREE_GAMES_ENDPOINT =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions";
const EPIC_FALLBACK_FREE_GAMES_URL = "https://store.epicgames.com/free-games";
const IGNORED_SELLERS = new Set(["epic dev test account"]);
const PREFERRED_IMAGE_TYPES = [
  "OfferImageTall",
  "Thumbnail",
  "OfferImageWide",
  "DieselStoreFrontWide",
] as const;

const epicElementSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullish(),
  productSlug: z.string().nullish(),
  urlSlug: z.string().nullish(),
  seller: z
    .object({
      name: z.string().nullish(),
    })
    .nullish(),
  keyImages: z
    .array(
      z.object({
        type: z.string(),
        url: z.string(),
      }),
    )
    .default([]),
  price: z
    .object({
      totalPrice: z.object({
        discountPrice: z.number(),
        originalPrice: z.number(),
        fmtPrice: z
          .object({
            originalPrice: z.string().nullish(),
          })
          .nullish(),
      }),
    })
    .nullish(),
  promotions: z
    .object({
      promotionalOffers: z
        .array(
          z.object({
            promotionalOffers: z.array(
              z.object({
                startDate: z.string().min(1),
                endDate: z.string().min(1),
                discountSetting: z
                  .object({
                    discountPercentage: z.number(),
                  })
                  .nullish(),
              }),
            ),
          }),
        )
        .default([]),
    })
    .nullish(),
  catalogNs: z
    .object({
      mappings: z
        .array(
          z.object({
            pageSlug: z.string().nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
  offerMappings: z
    .array(
      z.object({
        pageSlug: z.string().nullish(),
      }),
    )
    .nullish(),
});

const epicApiResponseSchema = z.object({
  data: z.object({
    Catalog: z.object({
      searchStore: z.object({
        elements: z.array(epicElementSchema),
      }),
    }),
  }),
});

type EpicCatalogElement = z.infer<typeof epicElementSchema>;

export interface EpicFreeOffer {
  readonly offerKey: string;
  readonly offerId: string;
  readonly title: string;
  readonly seller: string | undefined;
  readonly description: string | undefined;
  readonly originalPriceLabel: string | undefined;
  readonly imageUrl: string | undefined;
  readonly storeUrl: string;
  readonly promoStart: string;
  readonly promoEnd: string;
}

interface ActivePromoWindow {
  readonly startDate: string;
  readonly endDate: string;
}

export class EpicStoreClient {
  private readonly fetchFn: typeof fetch;

  public constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn;
  }

  public async fetchActiveFreeOffers(
    region: string,
    now: Temporal.Instant,
  ): Promise<EpicFreeOffer[]> {
    const url = new URL(EPIC_FREE_GAMES_ENDPOINT);
    url.searchParams.set("locale", "en-US");
    url.searchParams.set("country", region);
    url.searchParams.set("allowCountries", region);

    const response = await this.fetchFn(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        Origin: "https://store.epicgames.com",
      },
    });

    if (!response.ok) {
      throw new Error(`Epic Games Store API HTTP ${response.status}`);
    }

    const parsed = epicApiResponseSchema.parse(await response.json());
    const offers: EpicFreeOffer[] = [];
    const seenKeys = new Set<string>();

    for (const element of parsed.data.Catalog.searchStore.elements) {
      const offer = EpicStoreClient.mapToFreeOffer(element, now);
      if (offer && !seenKeys.has(offer.offerKey)) {
        seenKeys.add(offer.offerKey);
        offers.push(offer);
      }
    }

    return offers;
  }

  private static mapToFreeOffer(
    element: EpicCatalogElement,
    now: Temporal.Instant,
  ): EpicFreeOffer | undefined {
    if (element.price?.totalPrice.discountPrice !== 0) {
      return undefined;
    }

    const promo = EpicStoreClient.findActiveFreePromo(element, now);
    if (!promo) {
      return undefined;
    }

    const title = element.title.trim();
    return {
      offerKey: `${element.id}:${promo.startDate}`,
      offerId: element.id,
      title,
      seller: EpicStoreClient.resolveSeller(element.seller?.name),
      description: EpicStoreClient.resolveDescription(element.description, title),
      originalPriceLabel: EpicStoreClient.resolveOriginalPrice(element),
      imageUrl: EpicStoreClient.pickCoverImage(element.keyImages),
      storeUrl: EpicStoreClient.resolveStoreUrl(element),
      promoStart: promo.startDate,
      promoEnd: promo.endDate,
    };
  }

  private static findActiveFreePromo(
    element: EpicCatalogElement,
    now: Temporal.Instant,
  ): ActivePromoWindow | undefined {
    const groups = element.promotions?.promotionalOffers ?? [];
    const nowMs = now.epochMilliseconds;

    for (const group of groups) {
      for (const promo of group.promotionalOffers) {
        if (promo.discountSetting?.discountPercentage !== 0) {
          continue;
        }

        const startMs = instantFromIso(promo.startDate).epochMilliseconds;
        const endMs = instantFromIso(promo.endDate).epochMilliseconds;
        if (startMs <= nowMs && nowMs < endMs) {
          return { startDate: promo.startDate, endDate: promo.endDate };
        }
      }
    }

    return undefined;
  }

  private static cleanSlug(raw: string | null | undefined): string | undefined {
    if (!raw) {
      return undefined;
    }

    const trimmed = raw.trim().replace(/\/home$/i, "");
    if (trimmed.length === 0 || trimmed === "[]") {
      return undefined;
    }

    return trimmed;
  }

  private static resolveStoreUrl(element: EpicCatalogElement): string {
    const candidates = [
      element.catalogNs?.mappings?.[0]?.pageSlug,
      element.offerMappings?.[0]?.pageSlug,
      element.productSlug,
      element.urlSlug,
    ];

    for (const candidate of candidates) {
      const slug = EpicStoreClient.cleanSlug(candidate);
      if (slug) {
        return `https://store.epicgames.com/p/${slug}`;
      }
    }

    return EPIC_FALLBACK_FREE_GAMES_URL;
  }

  private static pickCoverImage(keyImages: EpicCatalogElement["keyImages"]): string | undefined {
    for (const preferredType of PREFERRED_IMAGE_TYPES) {
      const match = keyImages.find((image) => image.type === preferredType);
      const normalized = normalizeImageUrl(match?.url);
      if (normalized) {
        return normalized;
      }
    }

    const fallback = keyImages.find((image) => image.type !== "VaultClosed");
    return normalizeImageUrl(fallback?.url);
  }

  private static resolveSeller(rawSeller: string | null | undefined): string | undefined {
    const trimmed = rawSeller?.trim();
    if (!trimmed || IGNORED_SELLERS.has(trimmed.toLowerCase())) {
      return undefined;
    }
    return trimmed;
  }

  private static resolveDescription(
    rawDescription: string | null | undefined,
    title: string,
  ): string | undefined {
    const trimmed = rawDescription?.trim();
    if (!trimmed || trimmed.toLowerCase() === title.trim().toLowerCase()) {
      return undefined;
    }
    return trimmed;
  }

  private static resolveOriginalPrice(element: EpicCatalogElement): string | undefined {
    const totalPrice = element.price?.totalPrice;
    if (!totalPrice || totalPrice.originalPrice <= 0) {
      return undefined;
    }

    const formatted = totalPrice.fmtPrice?.originalPrice?.trim();
    if (!formatted || formatted === "0") {
      return undefined;
    }

    return formatted;
  }
}

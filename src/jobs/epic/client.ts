import { z } from "zod";
import { normalizeImageUrl } from "../../lib/text";
import { instantFromIso } from "../../lib/time";
import { EpicCatalogEnricher, epicCatalogNsSchema, epicTotalPriceSchema } from "./enricher";

const EPIC_FREE_GAMES_ENDPOINT =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions";
const EPIC_FALLBACK_FREE_GAMES_URL = "https://store.epicgames.com/free-games";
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
      totalPrice: epicTotalPriceSchema,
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
  catalogNs: epicCatalogNsSchema,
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
  private readonly enricher: EpicCatalogEnricher;

  public constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn;
    this.enricher = new EpicCatalogEnricher(fetchFn);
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
      const mapped = EpicStoreClient.mapToFreeOffer(element, now);
      if (!mapped || seenKeys.has(mapped.offer.offerKey)) {
        continue;
      }

      seenKeys.add(mapped.offer.offerKey);
      offers.push(await this.maybeEnrichOffer(mapped.offer, mapped.slug, region));
    }

    return offers;
  }

  private async maybeEnrichOffer(
    offer: EpicFreeOffer,
    slug: string | undefined,
    region: string,
  ): Promise<EpicFreeOffer> {
    if (offer.originalPriceLabel && offer.description && offer.seller) {
      return offer;
    }

    const enriched = await this.enricher.lookup({ title: offer.title, slug, region });
    if (!enriched) {
      return offer;
    }

    return {
      ...offer,
      seller: offer.seller ?? enriched.seller,
      description: offer.description ?? enriched.description,
      originalPriceLabel: offer.originalPriceLabel ?? enriched.originalPriceLabel,
    };
  }

  private static mapToFreeOffer(
    element: EpicCatalogElement,
    now: Temporal.Instant,
  ): { readonly offer: EpicFreeOffer; readonly slug: string | undefined } | undefined {
    if (element.price?.totalPrice.discountPrice !== 0) {
      return undefined;
    }

    const promo = EpicStoreClient.findActiveFreePromo(element, now);
    if (!promo) {
      return undefined;
    }

    const title = element.title.trim();
    const slug = EpicStoreClient.resolveSlug(element);
    let storeUrl = EPIC_FALLBACK_FREE_GAMES_URL;
    if (slug) {
      storeUrl = `https://store.epicgames.com/p/${slug}`;
    }

    return {
      slug,
      offer: {
        offerKey: `${element.id}:${promo.startDate}`,
        offerId: element.id,
        title,
        seller: EpicCatalogEnricher.resolveSeller(element.seller?.name),
        description: EpicCatalogEnricher.resolveDescription(element.description, title),
        originalPriceLabel: EpicCatalogEnricher.formatOriginalPrice(element.price?.totalPrice),
        imageUrl: EpicStoreClient.pickCoverImage(element.keyImages),
        storeUrl,
        promoStart: promo.startDate,
        promoEnd: promo.endDate,
      },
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

  private static resolveSlug(element: EpicCatalogElement): string | undefined {
    const candidates = [
      element.catalogNs?.mappings?.[0]?.pageSlug,
      element.offerMappings?.[0]?.pageSlug,
      element.productSlug,
      element.urlSlug,
    ];

    for (const candidate of candidates) {
      const slug = EpicStoreClient.cleanSlug(candidate);
      if (slug) {
        return slug;
      }
    }

    return undefined;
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
}

import { z } from "zod";

const EPIC_GRAPHQL_ENDPOINT = "https://website.graphql.epicgames.com/graphql";
const IGNORED_SELLERS = new Set(["epic dev test account"]);
const SEARCH_STORE_QUERY = `
  query searchStore($country: String!, $locale: String!, $keywords: String!) {
    Catalog {
      searchStore(country: $country, locale: $locale, keywords: $keywords, count: 5) {
        elements {
          id
          title
          offerType
          productSlug
          urlSlug
          description
          seller {
            name
          }
          catalogNs {
            mappings(pageType: "productHome") {
              pageSlug
            }
          }
          price(country: $country) {
            totalPrice {
              originalPrice
              currencyCode
              currencyInfo {
                decimals
              }
              fmtPrice {
                originalPrice
              }
            }
          }
        }
      }
    }
  }
`;

export const epicCatalogNsSchema = z
  .object({
    mappings: z
      .array(
        z.object({
          pageSlug: z.string().nullish(),
        }),
      )
      .nullish(),
  })
  .nullish();

export const epicTotalPriceSchema = z.object({
  discountPrice: z.number().optional(),
  originalPrice: z.number(),
  currencyCode: z.string().nullish(),
  currencyInfo: z
    .object({
      decimals: z.number().int().min(0).max(4).default(2),
    })
    .nullish(),
  fmtPrice: z
    .object({
      originalPrice: z.string().nullish(),
    })
    .nullish(),
});

const enrichedElementSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  offerType: z.string().nullish(),
  productSlug: z.string().nullish(),
  urlSlug: z.string().nullish(),
  description: z.string().nullish(),
  seller: z
    .object({
      name: z.string().nullish(),
    })
    .nullish(),
  catalogNs: epicCatalogNsSchema,
  price: z
    .object({
      totalPrice: epicTotalPriceSchema,
    })
    .nullish(),
});

const searchStoreResponseSchema = z.object({
  data: z
    .object({
      Catalog: z
        .object({
          searchStore: z
            .object({
              elements: z.array(enrichedElementSchema).default([]),
            })
            .nullish(),
        })
        .nullish(),
    })
    .nullish(),
});

type EnrichedElement = z.infer<typeof enrichedElementSchema>;

interface EpicOfferEnrichment {
  readonly seller: string | undefined;
  readonly description: string | undefined;
  readonly originalPriceLabel: string | undefined;
}

export class EpicCatalogEnricher {
  private readonly fetchFn: typeof fetch;

  public constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn;
  }

  public async lookup(params: {
    readonly title: string;
    readonly slug: string | undefined;
    readonly region: string;
  }): Promise<EpicOfferEnrichment | undefined> {
    try {
      const response = await this.fetchFn(EPIC_GRAPHQL_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query: SEARCH_STORE_QUERY,
          variables: {
            country: params.region,
            locale: "en-US",
            keywords: params.title,
          },
        }),
      });

      if (!response.ok) {
        return undefined;
      }

      const parsed = searchStoreResponseSchema.parse(await response.json());
      const elements = parsed.data?.Catalog?.searchStore?.elements ?? [];
      const match = EpicCatalogEnricher.pickBestMatch(elements, params.title, params.slug);
      if (!match) {
        return undefined;
      }

      return {
        seller: EpicCatalogEnricher.resolveSeller(match.seller?.name),
        description: EpicCatalogEnricher.resolveDescription(match.description, params.title),
        originalPriceLabel: EpicCatalogEnricher.formatOriginalPrice(match.price?.totalPrice),
      };
    } catch {
      return undefined;
    }
  }

  public static formatOriginalPrice(
    totalPrice:
      | {
          readonly originalPrice: number;
          readonly currencyCode?: string | null | undefined;
          readonly currencyInfo?: { readonly decimals: number } | null | undefined;
          readonly fmtPrice?:
            | { readonly originalPrice?: string | null | undefined }
            | null
            | undefined;
        }
      | null
      | undefined,
  ): string | undefined {
    if (!totalPrice || totalPrice.originalPrice <= 0) {
      return undefined;
    }

    const formatted = totalPrice.fmtPrice?.originalPrice?.trim();
    if (formatted && formatted !== "0") {
      return formatted;
    }

    const currencyCode = totalPrice.currencyCode?.trim();
    if (!currencyCode) {
      return undefined;
    }

    const decimals = totalPrice.currencyInfo?.decimals ?? 2;
    const majorAmount = totalPrice.originalPrice / 10 ** decimals;
    try {
      return new Intl.NumberFormat("fi-FI", {
        style: "currency",
        currency: currencyCode,
      })
        .format(majorAmount)
        .replaceAll("\u00a0", " ");
    } catch {
      return `${majorAmount.toFixed(decimals)} ${currencyCode}`;
    }
  }

  private static pickBestMatch(
    elements: readonly EnrichedElement[],
    title: string,
    slug: string | undefined,
  ): EnrichedElement | undefined {
    const normalizedTitle = title.trim().toLowerCase();
    const normalizedSlug = slug?.trim().toLowerCase();

    let best: EnrichedElement | undefined;
    let bestScore = 0;

    for (const element of elements) {
      const score = EpicCatalogEnricher.scoreCandidate(element, normalizedTitle, normalizedSlug);
      if (score > bestScore) {
        bestScore = score;
        best = element;
      }
    }

    return best;
  }

  private static scoreCandidate(
    element: EnrichedElement,
    normalizedTitle: string,
    normalizedSlug: string | undefined,
  ): number {
    let score = 0;
    if (normalizedSlug && EpicCatalogEnricher.matchesSlug(element, normalizedSlug)) {
      score += 10;
    }
    if (element.title.trim().toLowerCase() === normalizedTitle) {
      score += 6;
    }
    if (score === 0) {
      return 0;
    }
    if (element.offerType === "BASE_GAME") {
      score += 4;
    }
    if ((element.price?.totalPrice.originalPrice ?? 0) > 0) {
      score += 2;
    }
    return score;
  }

  private static matchesSlug(element: EnrichedElement, normalizedSlug: string): boolean {
    const candidates = [
      element.productSlug,
      element.catalogNs?.mappings?.[0]?.pageSlug,
      element.urlSlug,
    ];
    for (const candidate of candidates) {
      const cleaned = candidate
        ?.trim()
        .replace(/\/home$/i, "")
        .toLowerCase();
      if (cleaned === normalizedSlug) {
        return true;
      }
    }
    return false;
  }

  public static resolveSeller(rawSeller: string | null | undefined): string | undefined {
    const trimmed = rawSeller?.trim();
    if (!trimmed || IGNORED_SELLERS.has(trimmed.toLowerCase())) {
      return undefined;
    }
    return trimmed;
  }

  public static resolveDescription(
    rawDescription: string | null | undefined,
    title: string,
  ): string | undefined {
    const trimmed = rawDescription?.trim();
    if (!trimmed || trimmed.toLowerCase() === title.trim().toLowerCase()) {
      return undefined;
    }
    return trimmed;
  }
}

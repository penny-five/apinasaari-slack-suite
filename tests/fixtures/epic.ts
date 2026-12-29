export const jsonResponse = (body: unknown): Response => {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

export const makeEpicResponse = (elements: readonly Record<string, unknown>[]) => {
  return { data: { Catalog: { searchStore: { elements } } } };
};

export const makePromo = (startDate: string, endDate: string) => {
  return {
    promotionalOffers: [
      { promotionalOffers: [{ startDate, endDate, discountSetting: { discountPercentage: 0 } }] },
    ],
  };
};

export const weeklyOfferElement = (overrides: Record<string, unknown> = {}) => {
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

export const mysteryOfferElement = (overrides: Record<string, unknown> = {}) => {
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

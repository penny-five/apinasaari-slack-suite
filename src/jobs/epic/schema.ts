import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const epicSeenOffers = sqliteTable("epic_seen_offers", {
  offerKey: text("offer_key").primaryKey(),
  offerId: text("offer_id").notNull(),
  title: text("title").notNull(),
  promoStart: text("promo_start").notNull(),
  promoEnd: text("promo_end").notNull(),
  firstSeenAt: text("first_seen_at").notNull(),
  announcedAt: text("announced_at"),
});

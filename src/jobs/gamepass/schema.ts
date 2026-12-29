import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const gamepassSeenGames = sqliteTable("gamepass_seen_games", {
  productId: text("product_id").primaryKey(),
  title: text("title"),
  firstSeenAt: text("first_seen_at").notNull(),
  announcedAt: text("announced_at"),
});

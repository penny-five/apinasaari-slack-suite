CREATE TABLE `epic_seen_offers` (
	`offer_key` text PRIMARY KEY NOT NULL,
	`offer_id` text NOT NULL,
	`title` text NOT NULL,
	`promo_start` text NOT NULL,
	`promo_end` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`announced_at` text
);
--> statement-breakpoint
CREATE TABLE `gamepass_seen_games` (
	`product_id` text PRIMARY KEY NOT NULL,
	`title` text,
	`first_seen_at` text NOT NULL,
	`announced_at` text
);

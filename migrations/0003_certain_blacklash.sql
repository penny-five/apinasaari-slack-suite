CREATE TABLE `poll_polls` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`message_ts` text,
	`creator_user_id` text NOT NULL,
	`question` text NOT NULL,
	`options_json` text NOT NULL,
	`allow_multiple` integer DEFAULT false NOT NULL,
	`is_anonymous` integer DEFAULT false NOT NULL,
	`is_closed` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`closed_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_poll_polls_channel_created` ON `poll_polls` (`channel_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `poll_votes` (
	`poll_id` text NOT NULL,
	`user_id` text NOT NULL,
	`option_index` integer NOT NULL,
	`voted_at` text NOT NULL,
	PRIMARY KEY(`poll_id`, `user_id`, `option_index`)
);
--> statement-breakpoint
CREATE INDEX `idx_poll_votes_poll` ON `poll_votes` (`poll_id`);
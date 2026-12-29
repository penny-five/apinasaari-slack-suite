CREATE TABLE `message_analysis_processed` (
	`message_key` text PRIMARY KEY NOT NULL,
	`channel_id` text NOT NULL,
	`message_ts` text NOT NULL,
	`trigger_user_id` text NOT NULL,
	`trigger_reaction` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`completed_at` text
);

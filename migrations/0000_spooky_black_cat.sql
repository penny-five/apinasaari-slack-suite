CREATE TABLE `job_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` text NOT NULL,
	`status` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`items_announced` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	`alert_sent` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_job_runs_job_started` ON `job_runs` (`job_id`,`started_at`);
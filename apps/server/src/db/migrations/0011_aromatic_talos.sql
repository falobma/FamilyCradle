CREATE TABLE `ai_insight` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text NOT NULL,
	`kind` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`language` text NOT NULL,
	`content` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`input_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`feedback` text,
	`feedback_by` text,
	`feedback_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`feedback_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ai_insight_family_child_created_idx` ON `ai_insight` (`family_id`,`child_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_insight_family_rev_idx` ON `ai_insight` (`family_id`,`rev`);--> statement-breakpoint
CREATE TABLE `ai_usage` (
	`family_id` text NOT NULL,
	`usage_date` text NOT NULL,
	`on_demand_calls` integer DEFAULT 0 NOT NULL,
	`total_calls` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_usage_family_date_unique` ON `ai_usage` (`family_id`,`usage_date`);
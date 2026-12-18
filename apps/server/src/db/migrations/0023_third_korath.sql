CREATE TABLE `ai_usage_event` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text,
	`user_id` text,
	`feature` text NOT NULL,
	`source_id` text,
	`model` text NOT NULL,
	`prompt_tokens` integer DEFAULT 0 NOT NULL,
	`completion_tokens` integer DEFAULT 0 NOT NULL,
	`thinking_tokens` integer DEFAULT 0 NOT NULL,
	`total_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`cost_source` text DEFAULT 'estimated' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ai_usage_event_family_created_idx` ON `ai_usage_event` (`family_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ai_usage_event_created_idx` ON `ai_usage_event` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ai_usage_event_source_unique` ON `ai_usage_event` (`source_id`) WHERE "ai_usage_event"."source_id" IS NOT NULL;
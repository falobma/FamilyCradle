CREATE TABLE `family_ai_override` (
	`family_id` text PRIMARY KEY NOT NULL,
	`ai_paused` integer DEFAULT false NOT NULL,
	`daily_on_demand_limit` integer,
	`daily_global_limit` integer,
	`weekly_insight_limit` integer,
	`note` text,
	`updated_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `system_banner` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`tone` text DEFAULT 'info' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`link_label` text,
	`link_url` text,
	`dismissible` integer DEFAULT true NOT NULL,
	`updated_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);

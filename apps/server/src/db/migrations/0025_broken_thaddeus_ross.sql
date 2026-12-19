CREATE TABLE `family_account_control` (
	`family_id` text PRIMARY KEY NOT NULL,
	`suspended` integer DEFAULT false NOT NULL,
	`reason` text,
	`suspended_at` text,
	`suspended_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`suspended_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `supporter_note` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`family_id` text,
	`sender_name` text NOT NULL,
	`amount_idr` integer,
	`message` text NOT NULL,
	`status` text DEFAULT 'unread' NOT NULL,
	`admin_note` text,
	`acknowledged_by` text,
	`acknowledged_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`acknowledged_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `supporter_note_status_created_idx` ON `supporter_note` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `supporter_note_user_created_idx` ON `supporter_note` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `system_ai_config` (
	`id` text PRIMARY KEY NOT NULL,
	`default_free_ai_enabled` integer DEFAULT true NOT NULL,
	`daily_on_demand_limit` integer,
	`daily_global_limit` integer,
	`weekly_insight_limit` integer,
	`updated_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `system_support_config` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`merchant_name` text DEFAULT 'FamilyCradle' NOT NULL,
	`nmid` text,
	`qris_image_data` text,
	`note_en` text,
	`note_id` text,
	`updated_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `user_account_control` (
	`user_id` text PRIMARY KEY NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`reason` text,
	`disabled_at` text,
	`disabled_by` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`disabled_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `family_ai_override` ADD `bonus_credits` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `family_ai_override` ADD `ai_expires_at` text;--> statement-breakpoint
ALTER TABLE `family_ai_override` ADD `on_expiry` text DEFAULT 'disable_ai' NOT NULL;--> statement-breakpoint
ALTER TABLE `family_ai_override` ADD `weekly_reset_at` text;
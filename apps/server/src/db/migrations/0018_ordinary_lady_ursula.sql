CREATE TABLE `child_photo` (
	`child_id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `curhat_audio` (
	`entry_id` text PRIMARY KEY NOT NULL,
	`mime_type` text NOT NULL,
	`data` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `curhat_entry`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `curhat_daily_summary` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text NOT NULL,
	`summary_date` text NOT NULL,
	`headline` text NOT NULL,
	`story` text NOT NULL,
	`mood` text DEFAULT 'hangat' NOT NULL,
	`highlights` text DEFAULT '[]' NOT NULL,
	`model` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`rev` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `curhat_daily_summary_child_date_unique` ON `curhat_daily_summary` (`child_id`,`summary_date`);--> statement-breakpoint
CREATE INDEX `curhat_daily_summary_family_rev_idx` ON `curhat_daily_summary` (`family_id`,`rev`);--> statement-breakpoint
CREATE TABLE `curhat_entry` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text NOT NULL,
	`created_by` text NOT NULL,
	`entry_date` text NOT NULL,
	`role` text NOT NULL,
	`input_mode` text DEFAULT 'text' NOT NULL,
	`content` text NOT NULL,
	`has_audio` integer DEFAULT false NOT NULL,
	`duration_sec` integer,
	`created_at` text NOT NULL,
	`deleted_at` text,
	`rev` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `curhat_entry_child_date_idx` ON `curhat_entry` (`child_id`,`entry_date`,`created_at`);--> statement-breakpoint
CREATE INDEX `curhat_entry_family_rev_idx` ON `curhat_entry` (`family_id`,`rev`);
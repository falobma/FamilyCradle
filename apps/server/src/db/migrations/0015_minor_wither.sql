CREATE TABLE `care_schedule` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text,
	`kind` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`daily_count` integer DEFAULT 8 NOT NULL,
	`interval_minutes` integer DEFAULT 180 NOT NULL,
	`start_time` text DEFAULT '06:00' NOT NULL,
	`carry_over_overnight` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`updated_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`rev` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `care_schedule_feeding_child_unique` ON `care_schedule` (`family_id`,`child_id`) WHERE "care_schedule"."kind" = 'feeding' AND "care_schedule"."child_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `care_schedule_pumping_family_unique` ON `care_schedule` (`family_id`) WHERE "care_schedule"."kind" = 'pumping' AND "care_schedule"."child_id" IS NULL;--> statement-breakpoint
CREATE INDEX `care_schedule_family_rev_idx` ON `care_schedule` (`family_id`,`rev`);--> statement-breakpoint
CREATE TABLE `care_schedule_check` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text,
	`kind` text NOT NULL,
	`checked_at` text NOT NULL,
	`note` text,
	`created_by` text NOT NULL,
	`updated_by` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`rev` integer DEFAULT 1 NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `care_schedule_check_family_rev_idx` ON `care_schedule_check` (`family_id`,`rev`);--> statement-breakpoint
CREATE INDEX `care_schedule_check_family_kind_checked_idx` ON `care_schedule_check` (`family_id`,`kind`,`checked_at`);
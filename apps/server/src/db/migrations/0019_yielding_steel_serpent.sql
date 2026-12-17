CREATE TABLE `medicine_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`family_id` text NOT NULL,
	`child_id` text NOT NULL,
	`name` text NOT NULL,
	`dose` real NOT NULL,
	`unit` text NOT NULL,
	`route` text,
	`concentration` text,
	`meal_timing` text DEFAULT 'anytime' NOT NULL,
	`schedule_mode` text NOT NULL,
	`times_of_day` text DEFAULT '[]' NOT NULL,
	`interval_hours` integer,
	`max_doses_per_24h` integer,
	`start_date` text NOT NULL,
	`duration_days` integer,
	`instructions` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_by` text NOT NULL,
	`updated_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	`version` integer DEFAULT 1 NOT NULL,
	`rev` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`family_id`) REFERENCES `family`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_id`) REFERENCES `child`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `medicine_plan_family_child_idx` ON `medicine_plan` (`family_id`,`child_id`,`status`);--> statement-breakpoint
CREATE INDEX `medicine_plan_family_rev_idx` ON `medicine_plan` (`family_id`,`rev`);
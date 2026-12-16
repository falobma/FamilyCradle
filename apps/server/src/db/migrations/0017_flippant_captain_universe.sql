ALTER TABLE `ai_insight` ADD `thinking_tokens` integer;--> statement-breakpoint
CREATE INDEX `ai_insight_family_created_idx` ON `ai_insight` (`family_id`,`created_at`);
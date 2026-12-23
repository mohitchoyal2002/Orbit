CREATE TABLE `workspace_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`workspace_name` text NOT NULL,
	`action` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_workspace_activity_created` ON `workspace_activity` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_workspace_activity_client_created` ON `workspace_activity` (`client_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `clients` ADD `tracking_enabled` integer DEFAULT 1 NOT NULL;
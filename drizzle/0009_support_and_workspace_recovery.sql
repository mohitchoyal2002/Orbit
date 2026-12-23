CREATE TABLE `support_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`message` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	`email_status` text DEFAULT 'pending' NOT NULL,
	`email_first_attempt_at` integer,
	`email_attempt_at` integer,
	`provider_id` text
);
--> statement-breakpoint
CREATE INDEX `idx_support_requests_created` ON `support_requests` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_support_requests_user_created` ON `support_requests` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `clients` ADD `archived_at` integer;
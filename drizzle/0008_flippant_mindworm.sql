CREATE TABLE `anonymous_metrics` (
	`client_id` text NOT NULL,
	`day` text NOT NULL,
	`event` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_anonymous_metrics_day` ON `anonymous_metrics` (`client_id`,`day`,`event`);--> statement-breakpoint
CREATE TABLE `voice_campaign_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`client_id` text NOT NULL,
	`lead_id` text NOT NULL,
	`call_id` text,
	`contact_type` text NOT NULL,
	`company` text DEFAULT '' NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	FOREIGN KEY (`campaign_id`) REFERENCES `voice_campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_voice_campaign_contact` ON `voice_campaign_contacts` (`campaign_id`,`lead_id`);--> statement-breakpoint
CREATE TABLE `voice_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_voice_campaigns_client` ON `voice_campaigns` (`client_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `memberships` ADD `role` text DEFAULT 'operator' NOT NULL;--> statement-breakpoint
ALTER TABLE `voice_calls` ADD `campaign_id` text;
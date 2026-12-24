CREATE TABLE `subscription_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`subscription_id` text NOT NULL,
	`client_id` text NOT NULL,
	`live` integer NOT NULL,
	`amount` integer NOT NULL,
	`refunded` integer DEFAULT 0 NOT NULL,
	`paid_at` integer NOT NULL,
	`invoice_id` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`period_start` integer,
	`period_end` integer,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_subscription_payments_client` ON `subscription_payments` (`client_id`,`paid_at`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`plan` text NOT NULL,
	`live` integer NOT NULL,
	`status` text DEFAULT 'created' NOT NULL,
	`paid_until` integer,
	`started_at` integer,
	`failed_at` integer,
	`created_by` text NOT NULL,
	`synced_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_subscriptions_client` ON `subscriptions` (`client_id`,`live`,`created_at`);
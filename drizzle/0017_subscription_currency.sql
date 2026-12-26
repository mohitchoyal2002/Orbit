ALTER TABLE `subscription_payments` ADD `method` text DEFAULT 'upi' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `currency` text DEFAULT 'INR' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `method` text;
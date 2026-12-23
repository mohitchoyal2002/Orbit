CREATE TABLE `whatsapp_accounts` (
	`client_id` text PRIMARY KEY NOT NULL,
	`waba_id` text NOT NULL,
	`phone_id` text,
	`display_phone` text DEFAULT '' NOT NULL,
	`verified_name` text DEFAULT '' NOT NULL,
	`token` text,
	`token_expires_at` integer,
	`pin` text,
	`status` text DEFAULT 'connected' NOT NULL,
	`error_code` text,
	`quality` text,
	`limit_tier` text,
	`on_app` integer DEFAULT 0 NOT NULL,
	`connected_by` text NOT NULL,
	`connected_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_whatsapp_accounts_phone` ON `whatsapp_accounts` (`phone_id`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_accounts_waba` ON `whatsapp_accounts` (`waba_id`);--> statement-breakpoint
CREATE TABLE `whatsapp_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`template_id` text NOT NULL,
	`title` text NOT NULL,
	`audience` text NOT NULL,
	`status` text DEFAULT 'sending' NOT NULL,
	`error_code` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`started_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`template_id`) REFERENCES `whatsapp_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_whatsapp_campaigns_client` ON `whatsapp_campaigns` (`client_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_campaigns_status` ON `whatsapp_campaigns` (`status`);--> statement-breakpoint
CREATE TABLE `whatsapp_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`phone` text,
	`user_id` text,
	`name` text DEFAULT '' NOT NULL,
	`opted_out_at` integer,
	`opt_out_source` text,
	`last_inbound_at` integer,
	`last_message_at` integer,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_whatsapp_contacts_phone` ON `whatsapp_contacts` (`client_id`,`phone`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_whatsapp_contacts_user` ON `whatsapp_contacts` (`client_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_contacts_recent` ON `whatsapp_contacts` (`client_id`,`last_message_at`);--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`contact_id` text NOT NULL,
	`campaign_id` text,
	`direction` text NOT NULL,
	`kind` text DEFAULT 'text' NOT NULL,
	`body` text NOT NULL,
	`template` text,
	`media_id` text,
	`status` text NOT NULL,
	`provider_id` text,
	`error_code` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_until` integer,
	`claim_token` text,
	`send_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`contact_id`) REFERENCES `whatsapp_contacts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `whatsapp_campaigns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_whatsapp_messages_thread` ON `whatsapp_messages` (`client_id`,`contact_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_messages_due` ON `whatsapp_messages` (`status`,`send_at`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_messages_provider` ON `whatsapp_messages` (`client_id`,`provider_id`);--> statement-breakpoint
CREATE INDEX `idx_whatsapp_messages_campaign` ON `whatsapp_messages` (`campaign_id`,`status`);--> statement-breakpoint
CREATE TABLE `whatsapp_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`meta_id` text NOT NULL,
	`name` text NOT NULL,
	`title` text NOT NULL,
	`language` text NOT NULL,
	`category` text NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	`format` text DEFAULT 'named' NOT NULL,
	`sendable` integer DEFAULT 1 NOT NULL,
	`header` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`footer` text DEFAULT '' NOT NULL,
	`buttons` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_whatsapp_templates_name` ON `whatsapp_templates` (`client_id`,`name`,`language`);--> statement-breakpoint
CREATE INDEX `idx_leads_client_phone` ON `leads` (`client_id`,`phone`);
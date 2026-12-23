ALTER TABLE `clients` ADD `whatsapp_offer_limit` integer;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD `charge` text;--> statement-breakpoint
CREATE INDEX `idx_whatsapp_messages_month` ON `whatsapp_messages` (`client_id`,`send_at`);
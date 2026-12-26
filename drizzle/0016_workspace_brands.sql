CREATE TABLE `workspace_brands` (
	`client_id` text PRIMARY KEY NOT NULL,
	`image` text NOT NULL,
	`accent` text NOT NULL,
	`base` text NOT NULL,
	`highlight` text NOT NULL,
	`mode` text NOT NULL,
	`backdrop` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE no action
);

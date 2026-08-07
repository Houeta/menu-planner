CREATE TABLE `menu_template_slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`template_id` integer NOT NULL,
	`day_offset` integer NOT NULL,
	`meal_type` text NOT NULL,
	`dish_id` integer,
	`servings` real DEFAULT 2 NOT NULL,
	`covered_by_key` text,
	FOREIGN KEY (`template_id`) REFERENCES `menu_templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_menu_template_slots_unique` ON `menu_template_slots` (`template_id`,`day_offset`,`meal_type`);--> statement-breakpoint
CREATE INDEX `idx_menu_template_slots_template` ON `menu_template_slots` (`template_id`);--> statement-breakpoint
CREATE TABLE `menu_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'saved' NOT NULL,
	`source_week_start` text NOT NULL,
	`params` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_menu_templates_kind` ON `menu_templates` (`kind`);
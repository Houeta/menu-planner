CREATE TABLE `dish_ingredients` (
	`dish_id` integer NOT NULL,
	`ingredient_id` integer NOT NULL,
	`amount` real NOT NULL,
	`unit` text NOT NULL,
	`is_optional` integer DEFAULT false NOT NULL,
	`note` text,
	PRIMARY KEY(`dish_id`, `ingredient_id`),
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_dish_ingredients_ingredient` ON `dish_ingredients` (`ingredient_id`);--> statement-breakpoint
CREATE TABLE `dishes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`meal_types` text NOT NULL,
	`base_servings` integer DEFAULT 2 NOT NULL,
	`cook_time_min` integer NOT NULL,
	`prep_ahead_hours` integer,
	`batch_friendly` integer DEFAULT false NOT NULL,
	`recipe_url` text,
	`notes` text,
	`kcal_override` real,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dishes_name_unique` ON `dishes` (`name`);--> statement-breakpoint
CREATE INDEX `idx_dishes_archived` ON `dishes` (`is_archived`);--> statement-breakpoint
CREATE TABLE `ingredient_aliases` (
	`ingredient_id` integer NOT NULL,
	`alias` text NOT NULL,
	PRIMARY KEY(`ingredient_id`, `alias`),
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_alias` ON `ingredient_aliases` (`alias`);--> statement-breakpoint
CREATE TABLE `ingredients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`canonical_name` text NOT NULL,
	`base_unit` text NOT NULL,
	`density_g_per_ml` real,
	`avg_weight_g` real,
	`kcal_per_100` real,
	`category` text NOT NULL,
	`is_pantry_staple` integer DEFAULT false NOT NULL,
	`shelf_life_days` integer,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ingredients_canonical_name_unique` ON `ingredients` (`canonical_name`);--> statement-breakpoint
CREATE INDEX `idx_ingredients_category` ON `ingredients` (`category`);--> statement-breakpoint
CREATE TABLE `menu_approvals` (
	`menu_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	PRIMARY KEY(`menu_id`, `user_id`),
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `menu_slots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`menu_id` integer NOT NULL,
	`date` text NOT NULL,
	`meal_type` text NOT NULL,
	`dish_id` integer,
	`servings` real DEFAULT 2 NOT NULL,
	`covered_by_slot_id` integer,
	`is_locked` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`covered_by_slot_id`) REFERENCES `menu_slots`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_menu_slots_unique` ON `menu_slots` (`menu_id`,`date`,`meal_type`);--> statement-breakpoint
CREATE INDEX `idx_menu_slots_menu` ON `menu_slots` (`menu_id`);--> statement-breakpoint
CREATE INDEX `idx_menu_slots_dish` ON `menu_slots` (`dish_id`);--> statement-breakpoint
CREATE TABLE `menus` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`week_start` text NOT NULL,
	`status` text NOT NULL,
	`params` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menus_week_start_unique` ON `menus` (`week_start`);--> statement-breakpoint
CREATE TABLE `pack_sizes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ingredient_id` integer NOT NULL,
	`size_in_base_unit` real NOT NULL,
	`label` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_pack_sizes_ingredient` ON `pack_sizes` (`ingredient_id`);--> statement-breakpoint
CREATE TABLE `ratings` (
	`user_id` integer NOT NULL,
	`dish_id` integer NOT NULL,
	`score` integer NOT NULL,
	PRIMARY KEY(`user_id`, `dish_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_ratings_dish` ON `ratings` (`dish_id`);--> statement-breakpoint
CREATE TABLE `shopping_checks` (
	`menu_id` integer NOT NULL,
	`ingredient_id` integer NOT NULL,
	`is_checked` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`menu_id`, `ingredient_id`),
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`telegram_chat_id` text,
	`daily_kcal_target` real,
	`notify_breakfast` text,
	`notify_lunch` text,
	`notify_dinner` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_name_unique` ON `users` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_telegram_chat_id_unique` ON `users` (`telegram_chat_id`);
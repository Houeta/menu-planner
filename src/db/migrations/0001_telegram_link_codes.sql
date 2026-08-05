ALTER TABLE `users` ADD `telegram_link_code` text;--> statement-breakpoint
ALTER TABLE `users` ADD `telegram_link_code_expires_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_telegram_link_code_unique` ON `users` (`telegram_link_code`);
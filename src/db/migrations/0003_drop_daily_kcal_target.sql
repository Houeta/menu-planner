-- `daily_kcal_target` is superseded by the per-person band added in 0002.
-- Carry across any value someone had already entered in /settings before dropping
-- the column: a schema change is not a licence to lose data. A single target
-- becomes a zero-width band, which is exactly what "I hold to 1200" means.
UPDATE `users`
SET `daily_kcal_min` = `daily_kcal_target`,
    `daily_kcal_max` = `daily_kcal_target`
WHERE `daily_kcal_target` IS NOT NULL
  AND `daily_kcal_min` IS NULL
  AND `daily_kcal_max` IS NULL;
--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `daily_kcal_target`;

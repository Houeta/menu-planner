import { z } from 'zod';

import { isIsoDate } from '@/domain/dates';
import { MENU_TEMPLATE_KINDS } from '@/domain/types';
import { isoDateSchema } from './menu';

/**
 * Saved-menu input validation.
 *
 * One schema per operation, defined once and shared (CLAUDE.md rule 4): the button
 * on the week page and the rename form on `/menus` both write `menu_templates.name`,
 * so they have to agree on what a name is — otherwise a week ends up saved under two
 * spaces through whichever entry point skipped the check.
 *
 * Note the calendar check layered on top of the format check. `applyTemplateToWeek`
 * writes `menus.week_start`, which is UNIQUE and is the key `startOfWeek()` looks a
 * week up by; a syntactically valid but impossible date such as '2026-02-30' would
 * store a week that nothing could ever find again.
 */

export const MENU_TEMPLATE_NAME_MAX_LENGTH = 80;

export const menuTemplateNameSchema = z
  .string()
  .trim()
  .min(1, 'Дайте збереженому меню назву')
  .max(MENU_TEMPLATE_NAME_MAX_LENGTH, 'Назва занадто довга');

const calendarDateSchema = isoDateSchema.refine(isIsoDate, 'Такої дати не існує');

export const saveMenuAsTemplateSchema = z.object({
  menuId: z.number().int().positive(),
  name: menuTemplateNameSchema,
  kind: z.enum(MENU_TEMPLATE_KINDS).default('saved'),
});

export const applyMenuTemplateSchema = z.object({
  templateId: z.number().int().positive(),
  /** Any day of the target week; the service snaps it to that week's Monday. */
  weekStart: calendarDateSchema,
});

export const renameMenuTemplateSchema = z.object({
  id: z.number().int().positive(),
  name: menuTemplateNameSchema,
});

export const menuTemplateIdSchema = z.object({
  id: z.number().int().positive(),
});

export type SaveMenuAsTemplateInput = z.infer<typeof saveMenuAsTemplateSchema>;
export type ApplyMenuTemplateInput = z.infer<typeof applyMenuTemplateSchema>;
export type RenameMenuTemplateInput = z.infer<typeof renameMenuTemplateSchema>;

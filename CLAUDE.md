# CLAUDE.md

Menu Planner — планувальник тижневого меню для двох людей.

**Повне ТЗ: `docs/SPEC.md`. Прочитай його перед першою задачею. Воно є джерелом істини — якщо цей файл і SPEC.md розходяться, правий SPEC.md.**

## Команди

```bash
npm run dev              # dev-сервер
npm run build            # прод-білд
npm test                 # Vitest (домен)
npm run test:e2e         # Playwright smoke
npm run lint             # ESLint + перевірка меж шарів
npm run typecheck        # tsc --noEmit
npm run db:generate      # Drizzle: згенерувати міграцію зі змін schema.ts
npm run db:migrate       # застосувати міграції
npm run db:seed          # завантажити seed-набір страв
npm run db:studio        # Drizzle Studio
```

## Архітектурні правила

**1. `src/domain/` — чистий TypeScript.** Жодних імпортів з `next`, `drizzle-orm`, `grammy`, жодного I/O. Тільки функції над структурами даних. Перевіряється лінтером.

**2. `src/services/` — єдина точка входу до бізнес-логіки.** Web (Server Actions), MCP і Telegram-бот викликають тільки цей шар. Ніхто з них не звертається до БД напряму й не містить бізнес-логіки.

Конкретна причина: страва, додана Claude через MCP, повинна пройти рівно ту саму валідацію інгредієнтів, що й форма в браузері. Дублювання логіки означає, що база засмічуватиметься через AI-канал.

**3. Валідація й дедуплікація — на сервері, не в промпті.** Опис MCP-тула — не місце для правил цілісності даних.

**4. Zod-схеми одні на всі шари.** Схема визначається один раз і використовується у Server Action, MCP-тулі й бот-хендлері.

## Домен: що легко зламати

**Нормалізація інгредієнтів — головний ризик проєкту.** Якщо `цибуля`, `лук` і `цибуля ріпчаста` стануть трьома записами, генератор перестане знаходити перетини інгредієнтів, а список покупок стане марним. Кожен новий інгредієнт проходить fuzzy-match; створення дубліката потребує явного `confirm_new`.

**Ккал не зберігаються в `dishes`.** Це derived value з `dish_ingredients` × `kcal_per_100`. Виняток — `kcal_override`.

**Невідома калорійність — це не нуль.** Якщо `kcal_per_100` не заданий, інгредієнт має бути явно позначений як невідомий в UI. Підстановка нуля тихо зіпсує всі розрахунки.

**Конверсія одиниць — тільки в бік `base_unit`.** Ніколи не конвертувати назад для відображення: показувати те, що ввів користувач.

**Слоти з `covered_by_slot_id` (залишки) не додають інгредієнтів до списку покупок.** Це найлегший спосіб отримати подвійні закупки.

## Стиль коду

- TypeScript strict. `any` заборонений; якщо тип невідомий — `unknown` + звуження.
- Server Components за замовчуванням. `'use client'` — тільки де реально потрібна інтерактивність.
- Server Actions замість API routes для мутацій з UI. API routes — тільки для webhook'ів, MCP і cron.
- Ніяких state manager'ів. `useState` + Server Components достатньо.
- Компоненти — на shadcn/ui. Не тягнути інші UI-бібліотеки.
- Українська: UI, повідомлення бота, текстовий контент. Англійська: код, коментарі, назви, commit messages.

## БД

- Зміна схеми = `npm run db:generate` + новий файл міграції. **Ніколи не правити вже застосовану міграцію.**
- Видалення інгредієнта, який використовується в стравах, заборонене — тільки merge.
- SQLite: не покладатись на конкурентні записи, застосунок однопроцесний.

## Тести

Обов'язкове покриття: `domain/units.ts`, `domain/kcal.ts`, `domain/generator/`, `domain/shopping/`, fuzzy-match інгредієнтів. Property-тест генератора — hard constraints не порушуються на 200 прогонів.

Не тестувати React-компоненти, MCP-обгортки й Telegram-хендлери — це тонкі шари над протестованим доменом.

## Процес

- Один мілстоун = одна гілка = один PR.
- Перед кодом мілстоуна — план у `docs/plan-M{n}.md`, узгодити перед реалізацією.
- Архітектурні рішення, яких немає в SPEC.md, фіксувати в `docs/DECISIONS.md`: дата, рішення, причина, альтернативи.
- Не полірувати UI до того, як флоу працює на реальних даних (див. M3 у SPEC.md).
- **Якщо вимога з SPEC.md виглядає помилковою — сказати й запитати, а не реалізувати молча по-своєму.**

## Секрети

Усе через env, `.env.example` тримати в актуальному стані. Ніколи не комітити `.env`, токен бота, bearer-токени MCP і cron.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

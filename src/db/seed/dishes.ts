import type { MealType, Unit } from '@/domain/types';

/**
 * Starter dish catalogue: ordinary Ukrainian home cooking.
 *
 * SPEC §5 makes 20+ dishes a hard prerequisite for M2 — a generator cannot be
 * evaluated on five dishes, because every algorithm looks identical at that size.
 * The set is also shaped to make the generator's scoring observable:
 *
 * - **Ingredient overlap is reachable.** Onion, carrot, potato and garlic recur
 *   across many dishes, so `W_OVERLAP` has something to find. A catalogue of 27
 *   dishes with disjoint ingredients would score every candidate identically.
 * - **Nine dishes are breakfast-capable.** With `minDaysBetweenRepeats` at 10, a
 *   seven-day week needs at least seven distinct options per meal type or
 *   generation fails on hard constraint 2.
 * - **Leftovers have candidates.** `batchFriendly` dishes with `cookTimeMin > 45`
 *   are the only ones the leftovers pass can use (SPEC §5), so soups and stews
 *   carry both.
 * - **Perishables are concentrated.** Dill, parsley and fresh dairy appear in few
 *   dishes, which is what makes `W_PERISH` meaningful.
 *
 * Ingredient names are written the way a person would type them — several use
 * aliases (`фарш`, `курка`, `олія`) rather than canonical names, so seeding
 * exercises the same resolution path as the browser form and MCP.
 */

export type SeedDishIngredient = {
  readonly name: string;
  readonly amount: number;
  readonly unit: Unit;
  readonly isOptional?: boolean;
  readonly note?: string;
};

export type SeedDish = {
  readonly name: string;
  readonly mealTypes: readonly MealType[];
  readonly baseServings: number;
  readonly cookTimeMin: number;
  readonly prepAheadHours?: number;
  readonly batchFriendly?: boolean;
  readonly notes?: string;
  readonly kcalOverride?: number;
  readonly ingredients: readonly SeedDishIngredient[];
};

export const SEED_DISHES: readonly SeedDish[] = [
  // --- Breakfast -----------------------------------------------------------
  {
    name: 'Вівсянка з бананом',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 10,
    ingredients: [
      { name: 'вівсяні пластівці', amount: 100, unit: 'g' },
      { name: 'молоко', amount: 400, unit: 'ml' },
      { name: 'банан', amount: 1, unit: 'pcs' },
      { name: 'мед', amount: 20, unit: 'g' },
      { name: 'сіль', amount: 1, unit: 'pinch' },
      { name: 'горіхи', amount: 20, unit: 'g', isOptional: true },
    ],
  },
  {
    name: 'Омлет з сиром',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 15,
    ingredients: [
      { name: 'яйця', amount: 4, unit: 'pcs' },
      { name: 'молоко', amount: 60, unit: 'ml' },
      { name: 'сир твердий', amount: 50, unit: 'g', note: 'натерти' },
      { name: 'масло', amount: 15, unit: 'g' },
      { name: 'сіль', amount: 2, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },
  {
    name: 'Сирники',
    mealTypes: ['breakfast'],
    baseServings: 3,
    cookTimeMin: 25,
    batchFriendly: true,
    notes: 'Смачні й холодними наступного дня.',
    ingredients: [
      { name: 'сир кисломолочний', amount: 400, unit: 'g' },
      { name: 'яйця', amount: 1, unit: 'pcs' },
      { name: 'борошно', amount: 60, unit: 'g' },
      { name: 'цукор', amount: 30, unit: 'g' },
      { name: 'сіль', amount: 1, unit: 'pinch' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'сметана', amount: 60, unit: 'g', isOptional: true },
    ],
  },
  {
    name: 'Яєчня з помідорами',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 12,
    ingredients: [
      { name: 'яйця', amount: 4, unit: 'pcs' },
      { name: 'помідори', amount: 200, unit: 'g' },
      { name: 'зелена цибуля', amount: 20, unit: 'g' },
      { name: 'олія', amount: 15, unit: 'ml' },
      { name: 'сіль', amount: 2, unit: 'g' },
    ],
  },
  {
    name: 'Каша гречана з молоком',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 25,
    ingredients: [
      { name: 'гречка', amount: 120, unit: 'g' },
      { name: 'молоко', amount: 300, unit: 'ml' },
      { name: 'масло', amount: 20, unit: 'g' },
      { name: 'сіль', amount: 2, unit: 'g' },
    ],
  },
  {
    name: 'Йогурт з ягодами і горіхами',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 5,
    ingredients: [
      { name: 'йогурт', amount: 400, unit: 'g' },
      { name: 'заморожені ягоди', amount: 200, unit: 'g' },
      { name: 'горіхи', amount: 40, unit: 'g' },
      { name: 'мед', amount: 20, unit: 'g' },
    ],
  },
  {
    name: 'Грінки з сиром',
    mealTypes: ['breakfast'],
    baseServings: 2,
    cookTimeMin: 10,
    ingredients: [
      { name: 'хліб', amount: 120, unit: 'g' },
      { name: 'сир твердий', amount: 60, unit: 'g' },
      { name: 'яйця', amount: 2, unit: 'pcs' },
      { name: 'масло', amount: 20, unit: 'g' },
      { name: 'сіль', amount: 1, unit: 'g' },
    ],
  },
  {
    name: 'Шакшука',
    mealTypes: ['breakfast', 'lunch'],
    baseServings: 2,
    cookTimeMin: 25,
    ingredients: [
      { name: 'яйця', amount: 4, unit: 'pcs' },
      { name: 'томати в соку', amount: 400, unit: 'g' },
      { name: 'болгарський перець', amount: 150, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'часник', amount: 10, unit: 'g' },
      { name: 'паприка', amount: 3, unit: 'g' },
      { name: 'зіра', amount: 2, unit: 'g' },
      { name: 'оливкова олія', amount: 20, unit: 'ml' },
      { name: 'сіль', amount: 3, unit: 'g' },
    ],
  },
  {
    name: 'Бутерброди з тунцем',
    mealTypes: ['breakfast', 'lunch'],
    baseServings: 2,
    cookTimeMin: 10,
    ingredients: [
      { name: 'хліб житній', amount: 150, unit: 'g' },
      { name: 'тунець', amount: 185, unit: 'g' },
      { name: 'майонез', amount: 30, unit: 'g' },
      { name: 'зелена цибуля', amount: 15, unit: 'g' },
      { name: 'лимон', amount: 20, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },

  // --- Soups and stews (batch-friendly, leftover candidates) --------------
  {
    name: 'Борщ',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 6,
    cookTimeMin: 90,
    batchFriendly: true,
    notes: 'На другий день смачніший. Подавати зі сметаною.',
    ingredients: [
      { name: 'говядина', amount: 500, unit: 'g' },
      { name: 'буряк', amount: 300, unit: 'g', note: 'натерти' },
      { name: 'капуста', amount: 300, unit: 'g' },
      { name: 'картопля', amount: 400, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'паста томатна', amount: 50, unit: 'g' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'лавровий лист', amount: 1, unit: 'g' },
      { name: 'часник', amount: 10, unit: 'g' },
      { name: 'сіль', amount: 10, unit: 'g' },
      { name: 'чорний перець', amount: 2, unit: 'g' },
      { name: 'сметана', amount: 120, unit: 'g', isOptional: true },
    ],
  },
  {
    name: 'Суп курячий з вермішеллю',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 50,
    batchFriendly: true,
    ingredients: [
      { name: 'курка', amount: 300, unit: 'g' },
      { name: 'вермішель', amount: 100, unit: 'g' },
      { name: 'картопля', amount: 300, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'петрушка', amount: 20, unit: 'g' },
      { name: 'лавровий лист', amount: 1, unit: 'g' },
      { name: 'сіль', amount: 8, unit: 'g' },
    ],
  },
  {
    name: 'Сочевичний суп',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 50,
    batchFriendly: true,
    ingredients: [
      { name: 'сочевиця', amount: 250, unit: 'g' },
      { name: 'морква', amount: 120, unit: 'g' },
      { name: 'цибуля', amount: 120, unit: 'g' },
      { name: 'часник', amount: 12, unit: 'g' },
      { name: 'паста томатна', amount: 40, unit: 'g' },
      { name: 'курячий бульйон', amount: 800, unit: 'ml' },
      { name: 'куркума', amount: 3, unit: 'g' },
      { name: 'зіра', amount: 3, unit: 'g' },
      { name: 'оливкова олія', amount: 25, unit: 'ml' },
      { name: 'сіль', amount: 7, unit: 'g' },
    ],
  },
  {
    name: 'Тушкована капуста з свининою',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 60,
    batchFriendly: true,
    ingredients: [
      { name: 'капуста', amount: 800, unit: 'g' },
      { name: 'свинина', amount: 400, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'паста томатна', amount: 40, unit: 'g' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'лавровий лист', amount: 1, unit: 'g' },
      { name: 'сіль', amount: 8, unit: 'g' },
      { name: 'чорний перець', amount: 2, unit: 'g' },
    ],
  },
  {
    name: 'Овочеве рагу',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 50,
    batchFriendly: true,
    ingredients: [
      { name: 'кабачок', amount: 400, unit: 'g' },
      { name: 'баклажан', amount: 300, unit: 'g' },
      { name: 'болгарський перець', amount: 200, unit: 'g' },
      { name: 'помідори', amount: 300, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'часник', amount: 10, unit: 'g' },
      { name: 'олія', amount: 40, unit: 'ml' },
      { name: 'паприка', amount: 4, unit: 'g' },
      { name: 'сіль', amount: 8, unit: 'g' },
    ],
  },
  {
    name: 'Плов з куркою',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 60,
    batchFriendly: true,
    ingredients: [
      { name: 'рис', amount: 300, unit: 'g' },
      { name: 'курячі стегна', amount: 600, unit: 'g' },
      { name: 'морква', amount: 250, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'часник', amount: 15, unit: 'g' },
      { name: 'зіра', amount: 4, unit: 'g' },
      { name: 'олія', amount: 50, unit: 'ml' },
      { name: 'сіль', amount: 8, unit: 'g' },
    ],
  },
  {
    name: 'Голубці',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 5,
    cookTimeMin: 100,
    prepAheadHours: 2,
    batchFriendly: true,
    notes: 'Листя капусти краще заморозити заздалегідь — тоді не треба варити.',
    ingredients: [
      { name: 'капуста', amount: 900, unit: 'g' },
      { name: 'фарш', amount: 500, unit: 'g' },
      { name: 'рис', amount: 120, unit: 'g' },
      { name: 'морква', amount: 150, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'паста томатна', amount: 50, unit: 'g' },
      { name: 'сметана', amount: 100, unit: 'g' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'сіль', amount: 8, unit: 'g' },
      { name: 'чорний перець', amount: 2, unit: 'g' },
    ],
  },

  // --- Mains ---------------------------------------------------------------
  {
    name: 'Гречка з куркою',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 2,
    cookTimeMin: 35,
    ingredients: [
      { name: 'гречка', amount: 150, unit: 'g' },
      { name: 'курка', amount: 300, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'олія', amount: 25, unit: 'ml' },
      { name: 'хмелі-сунелі', amount: 3, unit: 'g' },
      { name: 'сіль', amount: 4, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },
  {
    name: 'Макарони з фаршем',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 35,
    ingredients: [
      { name: 'макарони', amount: 280, unit: 'g' },
      { name: 'фарш', amount: 400, unit: 'g' },
      { name: 'томати в соку', amount: 400, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'часник', amount: 10, unit: 'g' },
      { name: 'оливкова олія', amount: 30, unit: 'ml' },
      { name: 'орегано', amount: 3, unit: 'g' },
      { name: 'сир твердий', amount: 60, unit: 'g' },
      { name: 'сіль', amount: 6, unit: 'g' },
    ],
  },
  {
    name: 'Картопляне пюре з котлетами',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 4,
    cookTimeMin: 55,
    ingredients: [
      { name: 'картопля', amount: 800, unit: 'g' },
      { name: 'молоко', amount: 150, unit: 'ml' },
      { name: 'масло', amount: 40, unit: 'g' },
      { name: 'фарш', amount: 500, unit: 'g' },
      { name: 'яйця', amount: 1, unit: 'pcs' },
      { name: 'сухарі', amount: 50, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'олія', amount: 40, unit: 'ml' },
      { name: 'сіль', amount: 10, unit: 'g' },
      { name: 'чорний перець', amount: 2, unit: 'g' },
    ],
  },
  {
    name: 'Куряче філе з булгуром',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 2,
    cookTimeMin: 35,
    ingredients: [
      { name: 'курка', amount: 300, unit: 'g' },
      { name: 'булгур', amount: 150, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'болгарський перець', amount: 150, unit: 'g' },
      { name: 'оливкова олія', amount: 25, unit: 'ml' },
      { name: 'паприка', amount: 3, unit: 'g' },
      { name: 'сіль', amount: 4, unit: 'g' },
    ],
  },
  {
    name: 'Запечений лосось з овочами',
    mealTypes: ['dinner'],
    baseServings: 2,
    cookTimeMin: 40,
    ingredients: [
      { name: 'лосось', amount: 350, unit: 'g' },
      { name: 'кабачок', amount: 300, unit: 'g' },
      { name: 'болгарський перець', amount: 150, unit: 'g' },
      { name: 'оливкова олія', amount: 25, unit: 'ml' },
      { name: 'лимон', amount: 50, unit: 'g' },
      { name: 'сіль', amount: 4, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },
  {
    name: 'Скумбрія запечена',
    mealTypes: ['dinner'],
    baseServings: 2,
    cookTimeMin: 45,
    ingredients: [
      { name: 'скумбрія', amount: 500, unit: 'g' },
      { name: 'цибуля', amount: 150, unit: 'g' },
      { name: 'лимон', amount: 60, unit: 'g' },
      { name: 'олія', amount: 20, unit: 'ml' },
      { name: 'сіль', amount: 5, unit: 'g' },
      { name: 'чорний перець', amount: 2, unit: 'g' },
    ],
  },
  {
    name: 'Печериці тушковані з вершками',
    mealTypes: ['dinner'],
    baseServings: 2,
    cookTimeMin: 30,
    ingredients: [
      { name: 'печериці', amount: 400, unit: 'g' },
      { name: 'вершки', amount: 200, unit: 'ml' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'часник', amount: 8, unit: 'g' },
      { name: 'масло', amount: 25, unit: 'g' },
      { name: 'петрушка', amount: 15, unit: 'g' },
      { name: 'сіль', amount: 4, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },
  {
    name: 'Вареники з картоплею',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 5,
    cookTimeMin: 90,
    prepAheadHours: 1,
    batchFriendly: true,
    notes: 'Зліпити можна заздалегідь і заморозити.',
    ingredients: [
      { name: 'борошно', amount: 500, unit: 'g' },
      { name: 'картопля', amount: 700, unit: 'g' },
      { name: 'цибуля', amount: 200, unit: 'g' },
      { name: 'яйця', amount: 1, unit: 'pcs' },
      { name: 'масло', amount: 40, unit: 'g' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'сметана', amount: 150, unit: 'g', isOptional: true },
      { name: 'сіль', amount: 12, unit: 'g' },
    ],
  },
  {
    name: 'Запечена картопля з беконом',
    mealTypes: ['dinner'],
    baseServings: 3,
    cookTimeMin: 50,
    ingredients: [
      { name: 'картопля', amount: 800, unit: 'g' },
      { name: 'бекон', amount: 150, unit: 'g' },
      { name: 'часник', amount: 12, unit: 'g' },
      { name: 'олія', amount: 30, unit: 'ml' },
      { name: 'паприка', amount: 4, unit: 'g' },
      { name: 'орегано', amount: 2, unit: 'g' },
      { name: 'сіль', amount: 8, unit: 'g' },
    ],
  },
  {
    name: 'Кускус з овочами',
    mealTypes: ['lunch'],
    baseServings: 2,
    cookTimeMin: 25,
    ingredients: [
      { name: 'кускус', amount: 150, unit: 'g' },
      { name: 'кабачок', amount: 250, unit: 'g' },
      { name: 'болгарський перець', amount: 150, unit: 'g' },
      { name: 'помідори', amount: 200, unit: 'g' },
      { name: 'оливкова олія', amount: 25, unit: 'ml' },
      { name: 'орегано', amount: 2, unit: 'g' },
      { name: 'сіль', amount: 4, unit: 'g' },
    ],
  },

  // --- Salads and light meals ---------------------------------------------
  {
    name: 'Салат з тунцем і квасолею',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 2,
    cookTimeMin: 15,
    ingredients: [
      { name: 'тунець', amount: 185, unit: 'g' },
      { name: 'квасоля', amount: 400, unit: 'g' },
      { name: 'кукурудза', amount: 170, unit: 'g' },
      { name: 'цибуля', amount: 60, unit: 'g' },
      { name: 'огірок', amount: 150, unit: 'g' },
      { name: 'оливкова олія', amount: 20, unit: 'ml' },
      { name: 'сіль', amount: 3, unit: 'g' },
    ],
  },
  {
    name: 'Салат з огірками і помідорами',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 2,
    cookTimeMin: 10,
    ingredients: [
      { name: 'помідори', amount: 250, unit: 'g' },
      { name: 'огірок', amount: 200, unit: 'g' },
      { name: 'зелена цибуля', amount: 20, unit: 'g' },
      { name: 'кріп', amount: 15, unit: 'g' },
      { name: 'оливкова олія', amount: 20, unit: 'ml' },
      { name: 'сіль', amount: 3, unit: 'g' },
    ],
  },
  {
    name: 'Хумус з нуту',
    mealTypes: ['lunch'],
    baseServings: 4,
    cookTimeMin: 75,
    prepAheadHours: 12,
    batchFriendly: true,
    notes: 'Нут замочити на ніч — інакше вариться вдвічі довше.',
    ingredients: [
      { name: 'нут', amount: 300, unit: 'g' },
      { name: 'часник', amount: 15, unit: 'g' },
      { name: 'лимон', amount: 60, unit: 'g' },
      { name: 'оливкова олія', amount: 60, unit: 'ml' },
      { name: 'зіра', amount: 4, unit: 'g' },
      { name: 'сіль', amount: 6, unit: 'g' },
      { name: 'лаваш', amount: 2, unit: 'pcs' },
    ],
  },
  {
    name: 'Салат з моцарелою і помідорами',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 2,
    cookTimeMin: 10,
    ingredients: [
      { name: 'моцарела', amount: 125, unit: 'g' },
      { name: 'помідори', amount: 300, unit: 'g' },
      { name: 'оливкова олія', amount: 20, unit: 'ml' },
      { name: 'орегано', amount: 2, unit: 'g' },
      { name: 'сіль', amount: 3, unit: 'g' },
    ],
  },
  {
    name: 'Куряче філе з горошком і рисом',
    mealTypes: ['lunch', 'dinner'],
    baseServings: 3,
    cookTimeMin: 40,
    ingredients: [
      { name: 'курка', amount: 400, unit: 'g' },
      { name: 'рис', amount: 200, unit: 'g' },
      { name: 'зелений горошок', amount: 300, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'соєвий соус', amount: 30, unit: 'ml' },
      { name: 'олія', amount: 25, unit: 'ml' },
      { name: 'часник', amount: 10, unit: 'g' },
    ],
  },
  {
    name: 'Шпинат з яйцем і сиром',
    mealTypes: ['breakfast', 'dinner'],
    baseServings: 2,
    cookTimeMin: 20,
    ingredients: [
      { name: 'шпинат заморожений', amount: 300, unit: 'g' },
      { name: 'яйця', amount: 3, unit: 'pcs' },
      { name: 'сир твердий', amount: 60, unit: 'g' },
      { name: 'вершки', amount: 100, unit: 'ml' },
      { name: 'часник', amount: 8, unit: 'g' },
      { name: 'масло', amount: 20, unit: 'g' },
      { name: 'сіль', amount: 3, unit: 'g' },
      { name: 'чорний перець', amount: 1, unit: 'g' },
    ],
  },
];

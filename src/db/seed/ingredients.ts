import type { BaseUnit, Category } from '@/domain/types';

/**
 * Starter ingredient catalogue.
 *
 * This is reference data, not a claim about anyone's kitchen — it exists so the
 * generator has a realistic catalogue to work against, and it is expected to be
 * curated through the UI or MCP.
 *
 * Three things here are load-bearing rather than decorative:
 *
 * 1. **Aliases are correctness.** `лук`→`цибуля ріпчаста` and `томати`→`помідори
 *    свіжі` are unreachable by any string metric — the words share no letters. The
 *    aliases in this file are what make SPEC §8's own worked example behave as
 *    documented, and what stops a second onion row appearing the first time
 *    someone types Russian.
 * 2. **Some calories are deliberately `null`.** Spice mixes have no meaningful
 *    per-100 g figure. Leaving them unknown exercises the unknown-calorie path
 *    with real data instead of leaving it hypothetical.
 * 3. **`shelf_life_days` drives the generator's perishable penalty.** Herbs and
 *    fresh dairy carry short values on purpose: buying a bunch of dill for one
 *    dish is the waste SPEC §5 explicitly wants scored against.
 *
 * Calorie figures are ordinary reference values for RAW ingredients, per SPEC §8's
 * naming skill. They are approximate by design (SPEC §0).
 */

export type SeedPackSize = {
  readonly sizeInBaseUnit: number;
  readonly label: string;
  readonly isDefault?: boolean;
};

export type SeedIngredient = {
  readonly canonicalName: string;
  readonly baseUnit: BaseUnit;
  readonly category: Category;
  readonly kcalPer100: number | null;
  readonly aliases?: readonly string[];
  readonly densityGPerMl?: number;
  readonly avgWeightG?: number;
  readonly isPantryStaple?: boolean;
  readonly shelfLifeDays?: number;
  readonly packSizes?: readonly SeedPackSize[];
};

export const SEED_INGREDIENTS: readonly SeedIngredient[] = [
  // --- Vegetables ----------------------------------------------------------
  {
    canonicalName: 'цибуля ріпчаста',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 41,
    avgWeightG: 110,
    aliases: ['лук', 'цибуля', 'onion'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'морква',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 35,
    avgWeightG: 85,
    aliases: ['морковка', 'carrot'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'картопля',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 76,
    avgWeightG: 130,
    aliases: ['картошка', 'potato'],
    packSizes: [{ sizeInBaseUnit: 2000, label: '2 кг', isDefault: true }],
  },
  {
    canonicalName: 'буряк',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 43,
    avgWeightG: 200,
    aliases: ['бурак', 'свекла'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'капуста білоголова',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 28,
    aliases: ['капуста'],
    packSizes: [{ sizeInBaseUnit: 1500, label: '≈1.5 кг (головка)', isDefault: true }],
  },
  {
    canonicalName: 'помідори свіжі',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 20,
    avgWeightG: 120,
    shelfLifeDays: 7,
    // Unqualified "помідори" means fresh ones; the canned variant is always
    // named explicitly. Both the plural and singular are listed because 0.85 from
    // inflection alone sits below the 0.90 auto-match bar on purpose.
    aliases: ['томати', 'помідори', 'помідор', 'tomato'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'огірки свіжі',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 15,
    avgWeightG: 110,
    shelfLifeDays: 7,
    aliases: ['огірок', 'огурцы'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'перець солодкий',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 27,
    avgWeightG: 150,
    shelfLifeDays: 10,
    aliases: ['болгарський перець', 'паприка свіжа'],
  },
  {
    canonicalName: 'часник',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 143,
    avgWeightG: 5,
    aliases: ['чеснок', 'garlic'],
    packSizes: [{ sizeInBaseUnit: 100, label: '100 г', isDefault: true }],
  },
  {
    canonicalName: 'кріп свіжий',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 43,
    shelfLifeDays: 4,
    aliases: ['кріп', 'укроп'],
    packSizes: [{ sizeInBaseUnit: 30, label: 'пучок ≈30 г', isDefault: true }],
  },
  {
    canonicalName: 'петрушка свіжа',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 47,
    shelfLifeDays: 4,
    aliases: ['петрушка'],
    packSizes: [{ sizeInBaseUnit: 30, label: 'пучок ≈30 г', isDefault: true }],
  },
  {
    canonicalName: 'цибуля зелена',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 32,
    shelfLifeDays: 5,
    aliases: ['зелена цибуля', 'зеленый лук'],
  },
  {
    canonicalName: 'гриби печериці',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 27,
    shelfLifeDays: 5,
    aliases: ['печериці', 'шампіньони', 'грибы'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'кабачок',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 24,
    avgWeightG: 300,
    shelfLifeDays: 10,
    aliases: ['цукіні'],
  },
  {
    canonicalName: 'баклажан',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 24,
    avgWeightG: 250,
    shelfLifeDays: 8,
  },
  {
    canonicalName: 'шпинат свіжий',
    baseUnit: 'g',
    category: 'vegetables',
    kcalPer100: 23,
    shelfLifeDays: 4,
    aliases: ['шпинат'],
  },

  // --- Fruits --------------------------------------------------------------
  {
    canonicalName: 'яблуко',
    baseUnit: 'g',
    category: 'fruits',
    kcalPer100: 52,
    avgWeightG: 180,
    shelfLifeDays: 21,
    aliases: ['яблука', 'apple'],
  },
  {
    canonicalName: 'банан',
    baseUnit: 'g',
    category: 'fruits',
    kcalPer100: 89,
    avgWeightG: 120,
    shelfLifeDays: 6,
    aliases: ['банани'],
  },
  {
    canonicalName: 'лимон',
    baseUnit: 'g',
    category: 'fruits',
    kcalPer100: 29,
    avgWeightG: 100,
    shelfLifeDays: 21,
  },
  {
    canonicalName: 'ягоди заморожені',
    baseUnit: 'g',
    category: 'frozen',
    kcalPer100: 45,
    aliases: ['заморожені ягоди', 'ягідна смесь'],
    packSizes: [{ sizeInBaseUnit: 300, label: '300 г', isDefault: true }],
  },

  // --- Meat ----------------------------------------------------------------
  {
    canonicalName: 'куряче філе',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 110,
    shelfLifeDays: 3,
    aliases: ['курка', 'куряча грудка', 'філе куряче', 'chicken breast'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '≈1 кг', isDefault: true }],
  },
  {
    canonicalName: 'курячі стегна',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 185,
    shelfLifeDays: 3,
    aliases: ['стегна курячі', 'куряче стегно'],
  },
  {
    canonicalName: 'свинина',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 242,
    shelfLifeDays: 3,
    aliases: ['свиняче мʼясо'],
  },
  {
    canonicalName: 'фарш свинячо-говʼяжий',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 230,
    shelfLifeDays: 2,
    aliases: ['фарш', 'мясной фарш'],
    packSizes: [{ sizeInBaseUnit: 500, label: '500 г', isDefault: true }],
  },
  {
    // No 'говядина' alias: normalisation strips the apostrophe, so the Russian
    // spelling already resolves to this row and an explicit alias would be a
    // self-collision. 'телятина' is also deliberately absent — veal is a
    // different product, and an alias would block adding it later.
    canonicalName: 'говʼядина',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 187,
    shelfLifeDays: 3,
  },
  {
    canonicalName: 'бекон',
    baseUnit: 'g',
    category: 'meat',
    kcalPer100: 400,
    shelfLifeDays: 14,
    packSizes: [{ sizeInBaseUnit: 200, label: '200 г', isDefault: true }],
  },

  // --- Fish ----------------------------------------------------------------
  {
    canonicalName: 'лосось',
    baseUnit: 'g',
    category: 'fish',
    kcalPer100: 208,
    shelfLifeDays: 2,
    aliases: ['семга', 'філе лосося'],
  },
  {
    canonicalName: 'скумбрія',
    baseUnit: 'g',
    category: 'fish',
    kcalPer100: 205,
    shelfLifeDays: 2,
    aliases: ['макрель'],
  },
  {
    canonicalName: 'тунець консервований',
    baseUnit: 'g',
    category: 'canned',
    kcalPer100: 116,
    aliases: ['тунець', 'тунець у власному соку', 'тунец'],
    packSizes: [{ sizeInBaseUnit: 185, label: '185 г', isDefault: true }],
  },

  // --- Dairy ---------------------------------------------------------------
  {
    canonicalName: 'молоко',
    baseUnit: 'ml',
    category: 'dairy',
    kcalPer100: 60,
    densityGPerMl: 1.03,
    shelfLifeDays: 7,
    aliases: ['молоко 2.5%', 'milk'],
    packSizes: [{ sizeInBaseUnit: 900, label: '900 мл', isDefault: true }],
  },
  {
    canonicalName: 'вершки 20%',
    baseUnit: 'ml',
    category: 'dairy',
    kcalPer100: 206,
    densityGPerMl: 1.0,
    shelfLifeDays: 7,
    aliases: ['вершки', 'сливки'],
    packSizes: [{ sizeInBaseUnit: 200, label: '200 мл', isDefault: true }],
  },
  {
    canonicalName: 'сметана 20%',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 206,
    densityGPerMl: 1.0,
    shelfLifeDays: 10,
    aliases: ['сметана'],
    packSizes: [{ sizeInBaseUnit: 350, label: '350 г', isDefault: true }],
  },
  {
    canonicalName: 'сир твердий',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 364,
    shelfLifeDays: 21,
    aliases: ['сир', 'твердий сир', 'сыр'],
    packSizes: [{ sizeInBaseUnit: 200, label: '200 г', isDefault: true }],
  },
  {
    canonicalName: 'сир кисломолочний',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 121,
    shelfLifeDays: 5,
    aliases: ['творог', 'сир домашній', 'кисломолочний сир'],
    packSizes: [{ sizeInBaseUnit: 350, label: '350 г', isDefault: true }],
  },
  {
    canonicalName: 'йогурт натуральний',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 66,
    shelfLifeDays: 10,
    aliases: ['йогурт'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'масло вершкове',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 717,
    shelfLifeDays: 30,
    aliases: ['масло', 'сливочное масло'],
    packSizes: [{ sizeInBaseUnit: 200, label: '200 г', isDefault: true }],
  },
  {
    canonicalName: 'моцарела',
    baseUnit: 'g',
    category: 'dairy',
    kcalPer100: 280,
    shelfLifeDays: 14,
    aliases: ['моцарелла'],
    packSizes: [{ sizeInBaseUnit: 125, label: '125 г', isDefault: true }],
  },

  // --- Eggs ----------------------------------------------------------------
  {
    canonicalName: 'яйце куряче',
    baseUnit: 'pcs',
    category: 'eggs',
    kcalPer100: 157,
    avgWeightG: 58,
    shelfLifeDays: 25,
    aliases: ['яйця', 'яйце', 'egg'],
    packSizes: [{ sizeInBaseUnit: 10, label: '10 шт', isDefault: true }],
  },

  // --- Bread ---------------------------------------------------------------
  {
    canonicalName: 'хліб пшеничний',
    baseUnit: 'g',
    category: 'bread',
    kcalPer100: 265,
    shelfLifeDays: 4,
    aliases: ['хліб', 'булка'],
    packSizes: [{ sizeInBaseUnit: 500, label: 'буханка 500 г', isDefault: true }],
  },
  {
    canonicalName: 'хліб житній',
    baseUnit: 'g',
    category: 'bread',
    kcalPer100: 250,
    shelfLifeDays: 5,
    aliases: ['житній хліб', 'чорний хліб'],
  },
  {
    canonicalName: 'лаваш',
    baseUnit: 'pcs',
    category: 'bread',
    kcalPer100: 275,
    avgWeightG: 100,
    shelfLifeDays: 5,
    aliases: ['тонкий лаваш', 'піта'],
  },

  // --- Grains --------------------------------------------------------------
  {
    canonicalName: 'гречка',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 343,
    densityGPerMl: 0.8,
    aliases: ['гречана крупа', 'крупа гречана'],
    packSizes: [{ sizeInBaseUnit: 800, label: '800 г', isDefault: true }],
  },
  {
    canonicalName: 'рис',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 344,
    densityGPerMl: 0.85,
    aliases: ['рис довгозернистий', 'рисова крупа'],
    packSizes: [{ sizeInBaseUnit: 800, label: '800 г', isDefault: true }],
  },
  {
    canonicalName: 'макарони',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 350,
    aliases: ['паста', 'спагеті', 'вермішель'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'булгур',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 342,
    densityGPerMl: 0.8,
    packSizes: [{ sizeInBaseUnit: 500, label: '500 г', isDefault: true }],
  },
  {
    canonicalName: 'вівсяні пластівці',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 366,
    densityGPerMl: 0.4,
    aliases: ['геркулес', 'овсянка', 'вівсянка'],
    packSizes: [{ sizeInBaseUnit: 800, label: '800 г', isDefault: true }],
  },
  {
    canonicalName: 'борошно пшеничне',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 342,
    densityGPerMl: 0.53,
    isPantryStaple: true,
    aliases: ['борошно', 'мука'],
    packSizes: [{ sizeInBaseUnit: 2000, label: '2 кг', isDefault: true }],
  },
  {
    canonicalName: 'сухарі панірувальні',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 347,
    densityGPerMl: 0.5,
    isPantryStaple: true,
    aliases: ['паніровка', 'сухарі'],
  },
  {
    canonicalName: 'кускус',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 376,
    densityGPerMl: 0.8,
  },

  // --- Canned --------------------------------------------------------------
  {
    canonicalName: 'помідори консервовані',
    baseUnit: 'g',
    category: 'canned',
    kcalPer100: 32,
    aliases: ['томати в соку', 'томати консервовані', 'пасата'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'томатна паста',
    baseUnit: 'g',
    category: 'canned',
    kcalPer100: 82,
    densityGPerMl: 1.1,
    isPantryStaple: true,
    aliases: ['паста томатна'],
    packSizes: [{ sizeInBaseUnit: 70, label: '70 г', isDefault: true }],
  },
  {
    canonicalName: 'квасоля консервована',
    baseUnit: 'g',
    category: 'canned',
    kcalPer100: 91,
    aliases: ['квасоля', 'квасоля у власному соку', 'фасоль'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'кукурудза консервована',
    baseUnit: 'g',
    category: 'canned',
    kcalPer100: 86,
    aliases: ['кукурудза'],
    packSizes: [{ sizeInBaseUnit: 340, label: '340 г', isDefault: true }],
  },
  {
    canonicalName: 'нут сухий',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 364,
    aliases: ['нут', 'горох турецький'],
    packSizes: [{ sizeInBaseUnit: 500, label: '500 г', isDefault: true }],
  },
  {
    canonicalName: 'сочевиця',
    baseUnit: 'g',
    category: 'grains',
    kcalPer100: 352,
    aliases: ['червона сочевиця', 'лінза'],
    packSizes: [{ sizeInBaseUnit: 500, label: '500 г', isDefault: true }],
  },

  // --- Frozen --------------------------------------------------------------
  {
    canonicalName: 'горошок зелений заморожений',
    baseUnit: 'g',
    category: 'frozen',
    kcalPer100: 81,
    aliases: ['зелений горошок', 'горошок'],
    packSizes: [{ sizeInBaseUnit: 400, label: '400 г', isDefault: true }],
  },
  {
    canonicalName: 'шпинат заморожений',
    baseUnit: 'g',
    category: 'frozen',
    kcalPer100: 23,
    packSizes: [{ sizeInBaseUnit: 300, label: '300 г', isDefault: true }],
  },

  // --- Spices (pantry staples) --------------------------------------------
  {
    canonicalName: 'сіль',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 0,
    densityGPerMl: 1.2,
    isPantryStaple: true,
    aliases: ['соль'],
  },
  {
    canonicalName: 'перець чорний молотий',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 251,
    densityGPerMl: 0.5,
    isPantryStaple: true,
    aliases: ['чорний перець', 'перець молотий'],
  },
  {
    canonicalName: 'паприка молота',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 282,
    densityGPerMl: 0.45,
    isPantryStaple: true,
    aliases: ['паприка'],
  },
  {
    canonicalName: 'лавровий лист',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 313,
    isPantryStaple: true,
    aliases: ['лаврушка'],
  },
  {
    canonicalName: 'приправа хмелі-сунелі',
    baseUnit: 'g',
    category: 'spices',
    // Genuinely unknown: blend composition varies by producer, and no useful
    // per-100 g figure exists. Exactly one seed dish uses it, so the
    // unknown-calorie path is exercised by real data without every dish being
    // flagged incomplete — which would make the flag meaningless.
    kcalPer100: null,
    isPantryStaple: true,
    aliases: ['хмелі-сунелі'],
  },
  {
    canonicalName: 'орегано сушений',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 265,
    isPantryStaple: true,
    aliases: ['орегано', 'материнка'],
  },
  {
    canonicalName: 'зіра',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 375,
    isPantryStaple: true,
    aliases: ['кумин'],
  },
  {
    canonicalName: 'куркума',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: 354,
    isPantryStaple: true,
  },
  {
    canonicalName: 'сода харчова',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: null,
    isPantryStaple: true,
    aliases: ['сода'],
  },
  {
    canonicalName: 'розпушувач тіста',
    baseUnit: 'g',
    category: 'spices',
    kcalPer100: null,
    isPantryStaple: true,
    aliases: ['розпушувач', 'пекарський порошок'],
  },

  // --- Oils ----------------------------------------------------------------
  {
    canonicalName: 'олія соняшникова',
    baseUnit: 'ml',
    category: 'oils',
    kcalPer100: 884,
    densityGPerMl: 0.92,
    isPantryStaple: true,
    aliases: ['олія', 'соняшникова олія', 'растительное масло'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 л', isDefault: true }],
  },
  {
    canonicalName: 'олія оливкова',
    baseUnit: 'ml',
    category: 'oils',
    kcalPer100: 884,
    densityGPerMl: 0.91,
    isPantryStaple: true,
    aliases: ['оливкова олія', 'оливковое масло'],
    packSizes: [{ sizeInBaseUnit: 500, label: '500 мл', isDefault: true }],
  },
  {
    canonicalName: 'оцет столовий',
    baseUnit: 'ml',
    category: 'oils',
    kcalPer100: 18,
    densityGPerMl: 1.01,
    isPantryStaple: true,
    aliases: ['оцет', 'уксус'],
  },
  {
    canonicalName: 'соєвий соус',
    baseUnit: 'ml',
    category: 'oils',
    kcalPer100: 53,
    densityGPerMl: 1.1,
    isPantryStaple: true,
    aliases: ['соус соєвий'],
    packSizes: [{ sizeInBaseUnit: 250, label: '250 мл', isDefault: true }],
  },
  {
    canonicalName: 'майонез',
    baseUnit: 'g',
    category: 'oils',
    kcalPer100: 680,
    densityGPerMl: 0.95,
    shelfLifeDays: 60,
    packSizes: [{ sizeInBaseUnit: 300, label: '300 г', isDefault: true }],
  },
  {
    canonicalName: 'гірчиця',
    baseUnit: 'g',
    category: 'oils',
    kcalPer100: 143,
    densityGPerMl: 1.05,
    isPantryStaple: true,
  },

  // --- Sweets --------------------------------------------------------------
  {
    canonicalName: 'цукор',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 399,
    densityGPerMl: 0.85,
    isPantryStaple: true,
    aliases: ['сахар'],
    packSizes: [{ sizeInBaseUnit: 1000, label: '1 кг', isDefault: true }],
  },
  {
    canonicalName: 'мед',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 304,
    densityGPerMl: 1.42,
    isPantryStaple: true,
  },
  {
    canonicalName: 'какао порошок',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 228,
    densityGPerMl: 0.5,
    isPantryStaple: true,
    aliases: ['какао'],
  },
  {
    canonicalName: 'шоколад темний',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 546,
    aliases: ['чорний шоколад', 'шоколад'],
    packSizes: [{ sizeInBaseUnit: 100, label: '100 г', isDefault: true }],
  },
  {
    canonicalName: 'горіхи волоські',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 654,
    aliases: ['волоські горіхи', 'горіхи'],
    packSizes: [{ sizeInBaseUnit: 200, label: '200 г', isDefault: true }],
  },
  {
    canonicalName: 'ізюм',
    baseUnit: 'g',
    category: 'sweets',
    kcalPer100: 299,
    aliases: ['родзинки'],
  },

  // --- Drinks --------------------------------------------------------------
  {
    canonicalName: 'бульйон курячий',
    baseUnit: 'ml',
    category: 'drinks',
    kcalPer100: 15,
    densityGPerMl: 1.0,
    aliases: ['курячий бульйон', 'бульон'],
  },
  {
    canonicalName: 'кава молота',
    baseUnit: 'g',
    category: 'drinks',
    kcalPer100: null,
    isPantryStaple: true,
    aliases: ['кава'],
    packSizes: [{ sizeInBaseUnit: 250, label: '250 г', isDefault: true }],
  },
  {
    canonicalName: 'чай чорний',
    baseUnit: 'g',
    category: 'drinks',
    kcalPer100: null,
    isPantryStaple: true,
    aliases: ['чай'],
  },
];

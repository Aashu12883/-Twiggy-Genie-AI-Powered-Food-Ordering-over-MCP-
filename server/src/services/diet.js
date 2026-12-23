// Diet + allergen guardrails. Pure functions — the single source of truth used by search, menu, cart and checkout.

/** Which dish veg_types each diet may eat. */
const ALLOWED_VEG_TYPES = {
  veg: ['veg'],
  jain: ['veg'], // plus jain_friendly must be true
  eggetarian: ['veg', 'egg'],
  nonveg: ['veg', 'egg', 'nonveg'],
};

export function dietAllows(diet, dish) {
  const allowed = ALLOWED_VEG_TYPES[diet] || ALLOWED_VEG_TYPES.veg; // unknown diet → most restrictive non-jain
  if (!allowed.includes(dish.veg_type)) return false;
  if (diet === 'jain' && !dish.jain_friendly) return false;
  return true;
}

/**
 * Allergens implied by a dish's NAME. Restaurant tags can be wrong or missing, so we add a second,
 * conservative layer: only words that almost always mean the allergen is present. For allergies a
 * false positive (blocking a safe dish) is acceptable; a false negative is not.
 */
const NAME_ALLERGEN_RULES = {
  shellfish: /\b(prawns?|shrimps?|crabs?|lobsters?|jhinga|scampi)\b/i,
  dairy: /\b(paneer|malai|rasmalai|makhani|butter|cheese|ghee|kheer|lassi|khoya|rabri|gulab jamun)\b/i,
  peanut: /\b(peanuts?|groundnuts?|moongphali)\b/i,
  egg: /\b(eggs?|omelett?e|anda|bhurji)\b/i,
  tree_nut: /\b(cashews?|kaju|almonds?|badam|pista(chio)?s?|walnuts?)\b/i,
  gluten: /\b(naan|paratha|bhature|roti|kulcha|noodles?|pasta|bread|maida)\b/i,
  soy: /\b(soy|soya|tofu)\b/i,
};

export function inferAllergensFromName(name = '') {
  return Object.entries(NAME_ALLERGEN_RULES)
    .filter(([, re]) => re.test(name))
    .map(([allergen]) => allergen);
}

/** Union of the restaurant's tags and the name-based inference. Used everywhere allergens are checked. */
export function dishAllergens(dish) {
  return [...new Set([...(dish.allergens || []), ...inferAllergensFromName(dish.name)])];
}

export function allergenConflicts(userAllergens = [], dish) {
  const mine = new Set(userAllergens);
  return dishAllergens(dish).filter((a) => mine.has(a));
}

/** Dishes whose tags miss an allergen their name implies (data-quality report, printed at seed time). */
export function allergenTagMismatches(dishes) {
  return dishes
    .map((d) => ({ id: d.id || d._id, name: d.name, missing: inferAllergensFromName(d.name).filter((a) => !(d.allergens || []).includes(a)) }))
    .filter((m) => m.missing.length);
}

/**
 * Returns null if the user can safely order the dish, otherwise { code, message }.
 * Used as a hard gate in add_to_cart and re-checked at preview/place time.
 */
export function checkDishForUser(user, dish) {
  const conflicts = allergenConflicts(user.allergens, dish);
  if (conflicts.length) {
    return {
      code: 'ALLERGEN_CONFLICT',
      message: `${dish.name} contains ${conflicts.join(', ')}, which is in your allergen list.`,
    };
  }
  if (!dietAllows(user.diet, dish)) {
    const why = user.diet === 'jain' && dish.veg_type === 'veg' ? 'is not Jain-friendly' : `is ${dish.veg_type}`;
    return {
      code: 'DIET_CONFLICT',
      message: `${dish.name} ${why}, which does not fit your ${user.diet} diet.`,
    };
  }
  return null;
}

/**
 * Mongo filter that only matches dishes the user may eat, based on the stored tags.
 * Callers must ALSO post-filter with checkDishForUser to apply the name-based allergen layer.
 */
export function safeDishFilter(user) {
  const allowed = ALLOWED_VEG_TYPES[user.diet] || ALLOWED_VEG_TYPES.veg;
  const filter = { veg_type: { $in: allowed } };
  if (user.diet === 'jain') filter.jain_friendly = true;
  if (user.allergens?.length) filter.allergens = { $nin: user.allergens };
  return filter;
}

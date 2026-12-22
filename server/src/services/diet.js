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

export function allergenConflicts(userAllergens = [], dish) {
  const mine = new Set(userAllergens);
  return (dish.allergens || []).filter((a) => mine.has(a));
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

/** Mongo filter that only matches dishes the user may eat. */
export function safeDishFilter(user) {
  const allowed = ALLOWED_VEG_TYPES[user.diet] || ALLOWED_VEG_TYPES.veg;
  const filter = { veg_type: { $in: allowed } };
  if (user.diet === 'jain') filter.jain_friendly = true;
  if (user.allergens?.length) filter.allergens = { $nin: user.allergens };
  return filter;
}

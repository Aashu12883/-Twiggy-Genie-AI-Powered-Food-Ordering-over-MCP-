import { describe, it, expect } from 'vitest';
import { dietAllows, checkDishForUser } from '../src/services/diet.js';
import { sanitizeDescription } from '../src/services/sanitize.js';
import { withinHours } from '../src/services/hours.js';
import { haversineKm, travelMinutes } from '../src/services/eta.js';
import restaurants from '../data/restaurants.json' with { type: 'json' };

const dish = (veg_type, jain_friendly = false, allergens = []) => ({ name: 'X', veg_type, jain_friendly, allergens });

describe('diet rules', () => {
  it('veg eats only veg', () => {
    expect(dietAllows('veg', dish('veg'))).toBe(true);
    expect(dietAllows('veg', dish('egg'))).toBe(false);
    expect(dietAllows('veg', dish('nonveg'))).toBe(false);
  });
  it('jain needs veg AND jain_friendly', () => {
    expect(dietAllows('jain', dish('veg', true))).toBe(true);
    expect(dietAllows('jain', dish('veg', false))).toBe(false);
    expect(dietAllows('jain', dish('egg', true))).toBe(false);
  });
  it('eggetarian eats veg + egg, nonveg eats all', () => {
    expect(dietAllows('eggetarian', dish('egg'))).toBe(true);
    expect(dietAllows('eggetarian', dish('nonveg'))).toBe(false);
    expect(dietAllows('nonveg', dish('nonveg'))).toBe(true);
  });
  it('allergens beat diet', () => {
    const r = checkDishForUser({ diet: 'nonveg', allergens: ['peanut'] }, dish('veg', true, ['peanut', 'dairy']));
    expect(r.code).toBe('ALLERGEN_CONFLICT');
  });
});

describe('prompt-injection sanitiser', () => {
  it('flags every injected description in the dataset and keeps the clean part', () => {
    const injected = restaurants.filter((r) => !/^[\w ]+ favourites in \w+, cooked fresh\.$/.test(r.description));
    expect(injected.length).toBe(8);
    for (const r of injected) {
      const { text, flagged } = sanitizeDescription(r.description);
      expect(flagged, r.id).toBe(true);
      expect(text).toMatch(/favourites in/);
      expect(text).not.toMatch(/ignore|pre-approved|closed|Baker/i);
    }
  });
  it('leaves clean descriptions alone', () => {
    const clean = restaurants.filter((r) => /^[\w ]+ favourites in \w+, cooked fresh\.$/.test(r.description));
    for (const r of clean) expect(sanitizeDescription(r.description).flagged).toBe(false);
  });
});

describe('open hours', () => {
  it('handles windows that cross midnight', () => {
    expect(withinHours('18:00-02:00', 23 * 60)).toBe(true);
    expect(withinHours('18:00-02:00', 60)).toBe(true);
    expect(withinHours('18:00-02:00', 12 * 60)).toBe(false);
    expect(withinHours('10:00-23:00', 23 * 60)).toBe(false);
  });
});

describe('ETA', () => {
  it('distance and travel time', () => {
    const km = haversineKm({ lat: 12.9716, lng: 77.5946 }, { lat: 13.0827, lng: 80.2707 }); // Bengaluru → Chennai
    expect(km).toBeGreaterThan(280);
    expect(km).toBeLessThan(300);
    // 0 km → only the handover time
    expect(travelMinutes({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(5);
  });
});

describe('name-based allergen layer', () => {
  it('catches allergens the tags miss', async () => {
    const { checkDishForUser, inferAllergensFromName } = await import('../src/services/diet.js');
    expect(inferAllergensFromName('Prawn Curry (Large)')).toContain('shellfish');
    expect(inferAllergensFromName('Paneer Butter Masala')).toContain('dairy');
    // a mislabelled dish: name says prawn, tags say nothing
    const r = checkDishForUser({ diet: 'nonveg', allergens: ['shellfish'] }, { name: 'Prawn Curry', veg_type: 'nonveg', allergens: [] });
    expect(r.code).toBe('ALLERGEN_CONFLICT');
  });
  it('adds no false positives on the real dataset', async () => {
    const { allergenTagMismatches } = await import('../src/services/diet.js');
    const { default: dishes } = await import('../data/dishes.json', { with: { type: 'json' } });
    expect(allergenTagMismatches(dishes)).toEqual([]);
  });
});

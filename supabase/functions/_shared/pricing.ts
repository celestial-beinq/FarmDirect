/**
 * Pack sizes and prices for a crop.
 *
 * This file is the single source of truth for pricing: the website imports
 * it to SHOW prices, and the checkout function imports it to CHARGE them.
 * The server never trusts a price sent by the browser — it recalculates
 * from the database using this same code.
 *
 * Keep this file free of imports so both Angular and Deno can load it.
 */

export interface BuyOption {
  group: string;
  label: string;
  price: number;
  originalPrice: number;
  discountPercent: number;
}

export const UNIT_PLURALS: Record<string, string> = {
  kg: 'kg',
  bunch: 'bunches',
  piece: 'pieces',
  basket: 'baskets',
  box: 'boxes',
  tuber: 'tubers',
  bag: 'bags',
  bottle: 'bottles',
  pack: 'packs',
  liter: 'liters',
  derica: 'dericas',
  paint: 'paints',
};

const MAX_DISCOUNT_PERCENT = 1;

function makeOption(
  group: string,
  label: string,
  unitPrice: number,
  units: number,
  discountPercent = 0,
): BuyOption {
  const originalPrice = unitPrice * units;
  const clampedPercent = Math.min(MAX_DISCOUNT_PERCENT, Math.max(0, discountPercent));
  const bps = Math.round(clampedPercent * 100);
  const discount = Math.floor((originalPrice * bps) / 10000);
  const price = originalPrice - discount;
  return {
    group,
    label,
    price,
    originalPrice,
    discountPercent: discount > 0 ? clampedPercent : 0,
  };
}

/** `price` is the naira price of one `unit`. */
export function buyOptions(price: number, unit: string): BuyOption[] {
  if (unit === 'kg') {
    return [
      makeOption('By Weight', '5kg', price, 5),
      makeOption('By Weight', '10kg', price, 10),
      makeOption('By Weight', '25kg', price, 25),
      makeOption('By Basket', '1 basket (≈15kg)', price, 15, 0.5),
      makeOption('By Basket', '3 baskets (≈45kg)', price, 45, 1),
    ];
  }
  const plural = UNIT_PLURALS[unit] ?? unit;
  return [
    makeOption('Pack Size', `1 ${unit}`, price, 1),
    makeOption('Pack Size', `5 ${plural}`, price, 5, 0.5),
    makeOption('Pack Size', `10 ${plural}`, price, 10, 1),
  ];
}

/** Works out how many base units (e.g. baskets or kg) an option label + qty consumes. */
export function unitsFromOption(optionLabel: string | undefined, qty: number, unit: string): number {
  if (!optionLabel || qty <= 0) return Math.max(1, qty);
  if (unit === 'kg') {
    if (optionLabel.startsWith('5kg')) return 5 * qty;
    if (optionLabel.startsWith('10kg')) return 10 * qty;
    if (optionLabel.startsWith('25kg')) return 25 * qty;
    if (optionLabel.includes('1 basket')) return 15 * qty;
    if (optionLabel.includes('3 baskets')) return 45 * qty;
  }
  const match = optionLabel.match(/^(\d+)/);
  if (match) {
    return parseInt(match[1], 10) * qty;
  }
  return qty;
}


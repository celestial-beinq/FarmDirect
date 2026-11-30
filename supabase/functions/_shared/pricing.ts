/**
 * Prices, farmer discounts and delivery fees.
 *
 * This file is the single source of truth for money: the website imports it
 * to SHOW prices, and the checkout function imports it to CHARGE them. The
 * server never trusts a price sent by the browser; it recalculates from the
 * database using this same code, so what the buyer sees is exactly what is
 * debited. All amounts are whole naira.
 *
 * Keep this file free of imports so both Angular and Deno can load it.
 */

export interface BuyOption {
  group: string;
  label: string;
  /** What the buyer pays for one pack, after any farmer discount. */
  price: number;
  /** One pack before the discount (equal to `price` when there is none). */
  originalPrice: number;
  /** The farmer's discount applied to this pack (0 when none). */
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

/* ------------------------------------------------------------------------ */
/* Farmer discounts                                                          */
/* ------------------------------------------------------------------------ */

/** Farmers may discount a listing by 1–50%. Must match the database check. */
export const MAX_FARMER_DISCOUNT = 50;

/**
 * The discount that applies right now: the farmer's percentage if it is set
 * and has not passed its end date, otherwise 0.
 */
export function activeDiscount(
  percent: number | null | undefined,
  endsAt: string | null | undefined,
  now: number = Date.now(),
): number {
  const p = Math.floor(Number(percent) || 0);
  if (p < 1 || p > MAX_FARMER_DISCOUNT) return 0;
  if (endsAt) {
    const end = Date.parse(endsAt);
    if (Number.isFinite(end) && end <= now) return 0;
  }
  return p;
}

/** Applies a whole-number percentage to a whole-naira amount (rounded down in the buyer's favour). */
export function applyDiscount(amount: number, percent: number): number {
  if (percent <= 0) return amount;
  return amount - Math.floor((amount * percent) / 100);
}

function makeOption(group: string, label: string, unitPrice: number, units: number, discount: number): BuyOption {
  const originalPrice = unitPrice * units;
  const price = applyDiscount(originalPrice, discount);
  return { group, label, price, originalPrice, discountPercent: price < originalPrice ? discount : 0 };
}

/**
 * Pack sizes a crop is sold in. `price` is the naira price of one `unit`;
 * `discount` is the farmer's active discount (see activeDiscount). There is
 * no other discount: bigger packs cost exactly units × price.
 */
export function buyOptions(price: number, unit: string, discount = 0): BuyOption[] {
  if (unit === 'kg') {
    return [
      makeOption('By Weight', '5kg', price, 5, discount),
      makeOption('By Weight', '10kg', price, 10, discount),
      makeOption('By Weight', '25kg', price, 25, discount),
      makeOption('By Basket', '1 basket (≈15kg)', price, 15, discount),
      makeOption('By Basket', '3 baskets (≈45kg)', price, 45, discount),
    ];
  }
  const plural = UNIT_PLURALS[unit] ?? unit;
  return [
    makeOption('Pack Size', `1 ${unit}`, price, 1, discount),
    makeOption('Pack Size', `5 ${plural}`, price, 5, discount),
    makeOption('Pack Size', `10 ${plural}`, price, 10, discount),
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

/* ------------------------------------------------------------------------ */
/* Delivery fees                                                             */
/* ------------------------------------------------------------------------ */

/**
 * Default naira charged per farm order, by how far the farm is from the
 * buyer. Each farm can set its own (farm_delivery_rates); these apply until
 * it does.
 */
export const DELIVERY_FEES = {
  /** Farm and buyer in the same state. */
  sameState: 1500,
  /** Same geopolitical zone (e.g. both South-West). */
  sameZone: 3000,
  /** Different zones, or a location we could not recognise. */
  otherZone: 5000,
} as const;

export type DeliveryBand = keyof typeof DELIVERY_FEES;

/** A farm's delivery prices for each band, in naira. */
export type DeliveryRates = Record<DeliveryBand, number>;

/** Highest delivery price a farm may set. Must match the database check. */
export const MAX_DELIVERY_FEE = 100000;

/**
 * A farm's delivery prices from its database row ({ same_state, same_zone,
 * other_zone }), falling back to the defaults for anything missing or invalid.
 */
export function deliveryRates(
  row: { same_state?: unknown; same_zone?: unknown; other_zone?: unknown } | null | undefined,
): DeliveryRates {
  const pick = (value: unknown, fallback: number) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= MAX_DELIVERY_FEE ? n : fallback;
  };
  return {
    sameState: pick(row?.same_state, DELIVERY_FEES.sameState),
    sameZone: pick(row?.same_zone, DELIVERY_FEES.sameZone),
    otherZone: pick(row?.other_zone, DELIVERY_FEES.otherZone),
  };
}

export const DELIVERY_BAND_LABEL: Record<DeliveryBand, string> = {
  sameState: 'Same state',
  sameZone: 'Same region',
  otherZone: 'Other region',
};

/** Nigeria's 36 states + FCT, grouped into the six geopolitical zones. */
const ZONES: Record<string, string[]> = {
  'North Central': ['Benue', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Plateau', 'FCT'],
  'North East': ['Adamawa', 'Bauchi', 'Borno', 'Gombe', 'Taraba', 'Yobe'],
  'North West': ['Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Sokoto', 'Zamfara'],
  'South East': ['Abia', 'Anambra', 'Ebonyi', 'Enugu', 'Imo'],
  'South South': ['Akwa Ibom', 'Bayelsa', 'Cross River', 'Delta', 'Edo', 'Rivers'],
  'South West': ['Ekiti', 'Lagos', 'Ogun', 'Ondo', 'Osun', 'Oyo'],
};

const ZONE_OF = new Map<string, string>();
for (const [zone, states] of Object.entries(ZONES)) for (const s of states) ZONE_OF.set(s, zone);

/** Every state (+ FCT), alphabetically. */
export const NIGERIAN_STATES_FOR_DELIVERY: readonly string[] = [...ZONE_OF.keys()].sort((a, b) =>
  a.localeCompare(b),
);

/** The geopolitical zone a state belongs to ('' if unknown). */
export function zoneOf(state: string): string {
  return ZONE_OF.get(state) ?? '';
}

/** Spellings people actually type, mapped to the state name above. */
const STATE_PATTERNS: Array<[RegExp, string]> = [
  ...[...ZONE_OF.keys()]
    .filter((s) => s !== 'FCT')
    .map((s): [RegExp, string] => [new RegExp(`\\b${s.replace(' ', '[\\s-]*')}\\b`, 'gi'), s]),
  [/\bnassarawa\b/gi, 'Nasarawa'],
  [/\b(fct|abuja|federal capital territory)\b/gi, 'FCT'],
];

/**
 * Finds the Nigerian state in a free-text location such as
 * "Abeokuta, Ogun State" or "12 Allen Avenue, Ikeja, Lagos". When several are
 * mentioned, the last one wins (addresses end with the state). Returns '' if
 * none is recognised.
 */
export function detectState(text: string | null | undefined): string {
  const value = String(text ?? '');
  let best = '';
  let bestAt = -1;
  for (const [pattern, state] of STATE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of value.matchAll(pattern)) {
      if ((match.index ?? -1) >= bestAt) {
        best = state;
        bestAt = match.index ?? 0;
      }
    }
  }
  return best;
}

export interface DeliveryQuote {
  fee: number;
  band: DeliveryBand;
  farmState: string;
  buyerState: string;
}

/**
 * The delivery fee for one farm order, at the farm's own prices (or the
 * defaults). Unknown locations use the farthest band.
 */
export function deliveryFee(
  farmLocation: string | null | undefined,
  buyerLocation: string | null | undefined,
  rates: DeliveryRates = DELIVERY_FEES,
): DeliveryQuote {
  const farmState = detectState(farmLocation);
  const buyerState = detectState(buyerLocation);
  let band: DeliveryBand = 'otherZone';
  if (farmState && buyerState) {
    if (farmState === buyerState) band = 'sameState';
    else if (ZONE_OF.get(farmState) === ZONE_OF.get(buyerState)) band = 'sameZone';
  }
  return { fee: rates[band], band, farmState, buyerState };
}

/**
 * The buyer's location for delivery pricing: the state field when filled in,
 * otherwise the one-line address. Both the basket and checkout use this.
 */
export function buyerLocation(addressState: string | null | undefined, address: string | null | undefined): string {
  return addressState?.trim() ? addressState : String(address ?? '');
}

/**
 * Pool shares are paid now but the animal is delivered later with the whole
 * pool, so they don't add a delivery fee. Crops and whole animals do.
 */
export function needsDelivery(kinds: ReadonlyArray<'crop' | 'animal' | 'pool'>): boolean {
  return kinds.some((k) => k !== 'pool');
}

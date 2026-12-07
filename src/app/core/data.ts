/**
 * Types for the catalogue, plus the small amount of content that is part
 * of the site itself (stock photos, blog teasers, storage tips).
 * Products, farms, pools and orders live in Supabase — see store.service.ts.
 */
import {
  UNIT_PLURALS,
  activeDiscount,
  buyOptions as priceOptions,
  unitsFromOption,
} from '../../../supabase/functions/_shared/pricing';

export { UNIT_PLURALS, unitsFromOption } from '../../../supabase/functions/_shared/pricing';
export type { BuyOption } from '../../../supabase/functions/_shared/pricing';

/** Formats a crop unit with singular/plural agreement (e.g. 1 bunch, 5 bunches, 10 kg). */
export function formatUnit(unit: string, count: number): string {
  if (count === 1) return unit;
  return UNIT_PLURALS[unit] ?? `${unit}s`;
}

/**
 * Builds an image URL. Accepts a full URL, a site path such as
 * "/images/yam.jpg" (photos kept in public/images), or an Unsplash photo id.
 */
export function photo(image: string, width = 800): string {
  if (!image) return '';
  if (image.startsWith('http') || image.startsWith('/')) return image;
  return `https://images.unsplash.com/photo-${image}?w=${width}&q=70&auto=format&fit=crop`;
}

/** A photo kept in public/images (credited on /photo-credits). */
const local = (key: string) => `/images/${key}.jpg`;

/** Photos of real Nigerian produce, markets, farms and livestock. */
export const IMAGES = {
  // Scenes
  market: local('pepper-market'),
  pepperHarvest: local('pepper-harvest'),
  fruitStall: local('fruit-stall'),
  vegSpread: local('veg-spread'),
  plantation: local('plantation'),
  cattle: local('cattle'),
  beef: local('beef'),
  pineapple: local('pineapple'),
  vegmarket: local('vegmarket'),
  pepperSeller: local('pepper-seller'),
  /** Unsplash: harvest workers in a field. */
  farmer: '1605000797499-95a51c5269ae',
  farmerVerify: local('farmer-check'),
  farmfield: local('farmfield'),
  harvestbasket: local('harvestbasket'),
  herder: local('herder'),
  /** Portrait, 1280px wide: for tall frames that would blur a landscape photo. */
  yamfarm: local('yamfarm'),
  /** 1920px wide: for full-height background panels. */
  harvestWide: local('harvestbasket-wide'),
  dishes: local('dishes'),
  // Produce
  tomatoes: local('tomatoes'),
  ugu: local('ugu'),
  mango: local('mango'),
  plantain: local('plantain'),
  oranges: local('oranges'),
  yam: local('yam'),
  maize: local('maize'),
  beans: local('beans'),
  rice: local('rice'),
  palmoil: local('palmoil'),
  onions: local('onions'),
  // Livestock
  whitefulani: local('whitefulani'),
  gudali: local('gudali'),
  redbororo: local('redbororo'),
  redsokoto: local('redsokoto'),
  dwarfgoat: local('dwarfgoat'),
  balami: local('balami'),
  // Older names still used around the site
  vegMix: local('veg-spread'),
  fruitMix: local('fruit-stall'),
  potatoes: local('yam'),
  cow: local('whitefulani'),
  harvest: local('harvestbasket'),
  wheat: local('farmfield'),
  sunset: local('herder'),
  seedlings: local('ugu'),
} as const;

/* ------------------------------ Crops ------------------------------ */

export type CropCategory = 'Vegetables' | 'Fruits' | 'Tubers' | 'Grains';
export const CROP_CATEGORIES: CropCategory[] = ['Vegetables', 'Fruits', 'Tubers', 'Grains'];

export type ProductStatus = 'live' | 'pending' | 'paused' | 'rejected';

export interface Crop {
  id: string;
  name: string;
  category: CropCategory;
  /** Price in naira for one `unit`. */
  price: number;
  unit: string;
  tags: string[];
  image: string;
  gallery: string[];
  /** Where the farm is. */
  origin: string;
  description: string;
  highlights: string[];
  /** The farm that sells this crop. */
  farmerId: string;
  /** Available harvest quantity in `unit` (e.g. baskets or kg). */
  quantity: number;
  /** Only "live" crops from verified farms appear in the marketplace. */
  status: ProductStatus;
  /** When the listing was created (ISO date); missing on sample data. */
  createdAt?: string;
  /** Farmer's discount, 0–50% off every pack size (0 = none). */
  discountPercent?: number;
  /** When the discount stops (ISO date); missing = until the farmer removes it. */
  discountEndsAt?: string | null;
}

/**
 * Sorts newest first by the given date. Items without a date keep their
 * current order and go after dated ones, so the sort is stable.
 */
export function newestFirst<T>(list: readonly T[], date: (item: T) => string | undefined): T[] {
  const time = (item: T) => {
    const t = Date.parse(date(item) ?? '');
    return Number.isNaN(t) ? -Infinity : t;
  };
  return list
    .map((item, i) => ({ item, i, t: time(item) }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.item);
}

/**
 * The pack sizes a crop can be bought in. The prices come from the same
 * code the checkout function uses, so what is shown is what is charged.
 */
export function buyOptions(crop: Pick<Crop, 'price' | 'unit' | 'discountPercent' | 'discountEndsAt'>) {
  return priceOptions(crop.price, crop.unit, activeDiscount(crop.discountPercent, crop.discountEndsAt));
}

/** The farmer's discount on this crop right now (0 when none or expired). */
export function cropDiscount(crop: Pick<Crop, 'discountPercent' | 'discountEndsAt'>): number {
  return activeDiscount(crop.discountPercent, crop.discountEndsAt);
}

/** Photo used for a new listing until the farmer has real photos. */
export const DEFAULT_IMAGE: Record<CropCategory, string> = {
  Vegetables: IMAGES.vegMix,
  Fruits: IMAGES.fruitMix,
  Tubers: IMAGES.potatoes,
  Grains: IMAGES.rice,
};

const CROP_IMAGE_BY_NAME: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(locust|iru)\b/i, '/images/iru.jpg'],
  [/\b(white\s*beans?|cowpea|iron\s*beans?)\b/i, '/images/cowpea.jpg'],
  [/\b(drum\s*beans?|beans2)\b/i, '/images/beans2.jpg'],
  [/\b(beans?|oloyin|aganyin)\b/i, IMAGES.beans],
  [/\bofada\b/i, '/images/ofada.jpg'],
  [/\bacha|fonio|hungry rice\b/i, '/images/acha.jpg'],
  [/\bsorghum|guinea corn|dawa\b/i, '/images/sorghum.jpg'],
  [/\b(maize|corn)\b/i, IMAGES.maize],
  [/\begusi|melon seed/i, '/images/egusi.jpg'],
  [/\bogbono|apon\b/i, '/images/ogbono.jpg'],
  [/\bgroundnut|peanut/i, '/images/groundnut.jpg'],
  [/\bsesame|beniseed/i, '/images/sesame.jpg'],
  [/\byellow garri\b/i, '/images/yellowgarri.jpg'],
  [/\bgarri\b/i, '/images/garri.jpg'],
  [/\bhoney\b/i, '/images/honey.jpg'],
  [/\bpalm oil\b/i, IMAGES.palmoil],
  [/\brice\b/i, IMAGES.rice],
  [/\btomato/i, IMAGES.tomatoes],
  [/\bonion/i, IMAGES.onions],
  [/\brodo|scotch bonnet/i, '/images/rodo.jpg'],
  [/\btatashe/i, '/images/tatashe.jpg'],
  [/\bokra/i, '/images/okra.jpg'],
  [/\bewedu|jute mallow\b/i, '/images/ewedu.jpg'],
  [/\byam\b/i, IMAGES.yam],
  [/\bcassava/i, '/images/cassava.jpg'],
  [/\bsweet potato/i, '/images/sweetpotato.jpg'],
  [/\bplantain/i, IMAGES.plantain],
  [/\bmango/i, IMAGES.mango],
  [/\borange/i, IMAGES.oranges],
  [/\bpineapple/i, IMAGES.pineapple],
  [/\bwatermelon/i, '/images/watermelon.jpg'],
  [/\bavocado/i, '/images/avocado.jpg'],
  [/\bpawpaw|papaya/i, '/images/pawpaw.jpg'],
];

/** Picks a produce-matched stock image before falling back to the category default. */
export function defaultCropImage(category: CropCategory, name = ''): string {
  const specific = CROP_IMAGE_BY_NAME.find(([pattern]) => pattern.test(name))?.[1];
  return specific ?? DEFAULT_IMAGE[category];
}

/**
 * Replaces missing images or generic Grains-fallback (`/images/rice.jpg`) photos
 * with a crop-matched real photo (e.g. Beans -> `/images/beans.jpg`) while preserving
 * farmer uploads and intentional rice photos.
 */
export function resolveCropImage(
  image: string | undefined,
  category: CropCategory | string,
  name = '',
): string {
  const fallback = DEFAULT_IMAGE[category as CropCategory] ?? IMAGES.vegMix;
  const specific = CROP_IMAGE_BY_NAME.find(([pattern]) => pattern.test(name))?.[1];
  if (!image) return specific ?? fallback;
  if (image === IMAGES.rice && specific && specific !== IMAGES.rice) {
    return specific;
  }
  return image;
}

export const STORAGE_TIPS: Record<CropCategory, string> = {
  Vegetables:
    'Store leafy greens (Ugu, Ewedu, Shoko, Scent Leaves, Waterleaf) wrapped loosely in dry paper or airy bags in your crisper drawer. Keep plum tomatoes, tatashe, rodo and red onions in a ventilated basket at room temperature. Keep fresh ginger dry and unpeeled.',
  Fruits:
    'Allow Benue mangoes, sweet bananas, avocados, and papayas to ripen naturally at room temperature. Never refrigerate green cooking plantains. Soften bush pears (ube) in warm water right before serving.',
  Tubers:
    'Store Benue white & yellow yams, water yams, sweet potatoes and Irish potatoes in a dry, dark, well-ventilated space elevated on slats or baskets, never on damp concrete floors.',
  Grains:
    'Store honey beans, brown drum beans, Ofada rice, egusi, ogbono, and acha in airtight dry containers. Keep virgin palm oil and raw honey tightly sealed in a cool, dark pantry away from direct heat or moisture.',
};

/* ---------------------------- Livestock ---------------------------- */

export type AnimalType = 'Cow' | 'Goat' | 'Ram';
export const ANIMAL_TYPES: AnimalType[] = ['Cow', 'Goat', 'Ram'];

export interface Animal {
  id: string;
  name: string;
  type: AnimalType;
  /** Price in naira for the whole animal. */
  price: number;
  weight: string;
  /** Approximate dressed meat yield in kg. */
  yieldKg: number;
  origin: string;
  image: string;
  gallery: string[];
  /** Smallest contribution allowed in a shared pool. */
  minShare: number;
  farmerId: string;
}

export interface Pool {
  id: string;
  animalId: string;
  name: string;
  /** Naira needed to buy the animal. */
  target: number;
  /** Naira paid in so far. */
  raised: number;
  members: number;
  /** e.g. "2 days" or "4 hours". */
  closesIn: string;
  status: 'open' | 'funded' | 'cancelled';
}

/* ------------------------------ Blog ------------------------------- */

export interface Post {
  title: string;
  topic: string;
  minutes: number;
  excerpt: string;
  image: string;
  /** Where the card leads. */
  link: string;
  fragment?: string;
}

export const POSTS: Post[] = [
  {
    title: 'How to Tell Carbide-Ripened Fruit from the Real Thing',
    topic: 'Food Safety',
    minutes: 5,
    excerpt:
      'Uniform colour, a hard core and no smell are warning signs. Here is what naturally ripened fruit looks like.',
    image: IMAGES.mango,
    link: '/real-food',
    fragment: 'spot',
  },
  {
    title: 'From Farm Gate to Your Gate in Three Days',
    topic: 'How We Work',
    minutes: 6,
    excerpt: 'Why we only harvest after you order, and what happens between Thursday and Sunday.',
    image: IMAGES.harvest,
    link: '/how-it-works',
  },
  {
    title: 'Sharing a Cow: A Simple Guide for Families',
    topic: 'Livestock',
    minutes: 8,
    excerpt:
      'How buying pools work, what a share gets you, and how the meat is portioned and packed.',
    image: IMAGES.whitefulani,
    link: '/livestock',
  },
];

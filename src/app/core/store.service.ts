import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AddressParts, AppNotification, formatAddress,
  Farmer,
  FarmerStatus,
  Order,
  OrderStatus,
  Profile,
  Review,
  getFarmerVerificationErrors,
  isFarmerVerified,
} from './accounts';
import { AuthService } from './auth.service';
import { CartItem } from './cart.service';
import { Animal, Crop, CropCategory, Pool, ProductStatus, defaultCropImage, resolveCropImage, unitsFromOption } from './data';
import { MAX_FARMER_DISCOUNT, type DeliveryRates, deliveryRates } from '../../../supabase/functions/_shared/pricing';
import {
  MOCK_ANIMALS,
  MOCK_CROPS,
  MOCK_FARMERS,
  MOCK_ORDERS,
  MOCK_POOLS,
  MOCK_PROFILES,
  MOCK_REVIEWS,
} from './mock-data';
import {
  NG_PHONE_ERROR,
  cleanNgPhone,
  isNgPhone,
  sanitizeNumber,
  sanitizeText,
  sanitizeUrl,
} from './sanitizer';
import { Supabase, friendlyError } from './supabase';

const isUuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export interface ProductForm {
  name: string;
  category: CropCategory;
  price: number;
  unit: string;
  quantity?: number;
  description: string;
  /** Uploaded photo URL (product-images bucket). Empty = keep / use default. */
  image?: string;
  /** Farmer's discount, 0–50% off every pack size. 0 = no discount. */
  discountPercent?: number;
  /** Last day of the discount (YYYY-MM-DD); empty = until removed. */
  discountEndsOn?: string;
}

/**
 * Database values for a form's discount: the percentage, and the end of the
 * chosen last day in Nigeria (WAT, UTC+1), or null for no end date.
 */
function discountColumns(form: ProductForm): { discount_percent: number; discount_ends_at: string | null } {
  const percent = form.discountPercent ?? 0;
  const endsAt = percent > 0 && form.discountEndsOn ? `${form.discountEndsOn}T23:59:59+01:00` : null;
  return { discount_percent: percent, discount_ends_at: endsAt };
}

/** Public URLs of farmer-uploaded photos contain this path. */
const PRODUCT_IMAGE_PATH = '/storage/v1/object/public/product-images/';

const CROP_CATEGORY_SET = new Set<string>(['Vegetables', 'Fruits', 'Tubers', 'Grains']);

/**
 * Cleans a product form right before it is saved, whatever page it came from.
 * The limits match the database's own rules (which are the real protection,
 * since anyone can call the database directly).
 */
function cleanProductForm(form: ProductForm): ProductForm {
  return {
    name: sanitizeText(form.name, 120),
    category: (CROP_CATEGORY_SET.has(form.category) ? form.category : 'Vegetables') as CropCategory,
    price: Math.round(sanitizeNumber(form.price, 1, 100_000_000)),
    unit: sanitizeText(form.unit, 20) || 'kg',
    quantity: Math.floor(sanitizeNumber(form.quantity ?? 0, 0, 1_000_000)),
    description: sanitizeText(form.description, 2000),
    // Only our own uploaded photos (https, no quotes/spaces) are accepted here.
    image:
      form.image && /^https:\/\/[^\s"'<>`\\]+$/.test(form.image) && form.image.length <= 500
        ? form.image
        : undefined,
    discountPercent: Math.floor(sanitizeNumber(form.discountPercent ?? 0, 0, MAX_FARMER_DISCOUNT)),
    discountEndsOn:
      form.discountEndsOn && /^\d{4}-\d{2}-\d{2}$/.test(form.discountEndsOn) ? form.discountEndsOn : undefined,
  };
}

/** How long until a pool closes, in words. */
function timeLeft(closesAt: string): string {
  const hours = Math.round((new Date(closesAt).getTime() - Date.now()) / 3_600_000);
  if (hours <= 0) return 'closed';
  if (hours < 48) return hours === 1 ? '1 hour' : `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- rows come straight from the database */
const toReview = (row: any): Review => ({
  id: row.id,
  productId: row.product_id,
  customerId: row.customer_id ?? '',
  author: row.author_name,
  rating: row.rating,
  comment: row.comment,
  date: row.created_at,
});

/**
 * All marketplace data, read from and written to Supabase.
 *
 * `refresh()` simply asks for every table. The database's Row Level
 * Security decides what comes back: a shopper gets live products, a
 * customer also gets their own orders, a farmer their own listings and
 * orders, an admin everything. The app never has to filter for safety.
 */
@Injectable({ providedIn: 'root' })
export class StoreService {
  private readonly supabase = inject(Supabase);
  private readonly auth = inject(AuthService);

  readonly farmers = signal<Farmer[]>(this.supabase.configured ? [] : MOCK_FARMERS);
  /** Every crop listing this user is allowed to see. */
  readonly crops = signal<Crop[]>(this.supabase.configured ? [] : MOCK_CROPS);
  readonly animals = signal<Animal[]>(this.supabase.configured ? [] : MOCK_ANIMALS);
  readonly pools = signal<Pool[]>(this.supabase.configured ? [] : MOCK_POOLS);
  readonly orders = signal<Order[]>([]);
  /** Profiles this user may see: just their own, or everyone for admins. */
  readonly profiles = signal<Profile[]>([]);
  /** In-app notifications for the signed-in user (new orders, sales, confirmations). */
  readonly notifications = signal<AppNotification[]>([]);
  readonly unreadNotifications = computed(() => this.notifications().filter((n) => !n.readAt));

  /** False until the first load has finished. */
  readonly loaded = signal(false);
  /** The last problem talking to the server, for pages to show. */
  readonly error = signal('');
  /** When the data was last fetched, for the dashboards' "updated" note. */
  readonly updatedAt = signal<Date | null>(null);
  /** True while the realtime connection opened by `watch()` is up. */
  readonly live = signal(false);

  private watchCount = 0;
  private stopSharedWatch: (() => void) | null = null;
  private lastRefreshAt = 0;

  /** What shoppers can buy: approved listings from verified farms. */
  readonly liveCrops = computed(() => {
    const verified = new Set(
      this.farmers()
        .filter((f) => f.status === 'verified')
        .map((f) => f.id),
    );
    return this.crops().filter((c) => c.status === 'live' && verified.has(c.farmerId));
  });

  constructor() {
    // Load on start, and again whenever someone signs in or out,
    // because that changes what the database lets us see.
    effect(() => {
      this.auth.userId();
      untracked(() => void this.refresh());
    });
  }

  async refresh(): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      // On the server, or before Supabase is configured: nothing to load.
      if (!this.supabase.configured) this.loaded.set(true);
      return;
    }
    await this.auth.ready;
    const profile = this.auth.profile();
    const signedIn = !!profile?.id;
    const privilegedFarmReader = profile?.role === 'farmer' || profile?.role === 'admin';

    const [verifiedFarms, ownedOrAllFarms, farmKycs, products, pools, orders, profiles, notifications, deliveryRateRows] =
      await Promise.all([
        client.rpc('get_verified_farms'),
        privilegedFarmReader
          ? client.from('farms').select('id, owner_id, name, location, status, created_at').order('created_at')
          : { data: [], error: null },
        privilegedFarmReader
          ? client.from('farm_kyc').select('*')
          : { data: [], error: null },
        client.from('products').select('*').order('created_at'),
        client
          .from('pools')
          .select('id, product_id, name, target, raised, members, closes_at, status, created_at')
          .order('created_at'),
        signedIn
          ? client
              .from('orders')
              .select('*, order_items(*)')
              .order('created_at', { ascending: false })
          : { data: [], error: null },
        signedIn
          ? client.from('profiles').select('*').order('created_at')
          : { data: [], error: null },
        signedIn
          ? client
              .from('notifications')
              .select('id, kind, title, body, link, read_at, created_at')
              .order('created_at', { ascending: false })
              .limit(30)
          : { data: [], error: null },
        client.from('farm_delivery_rates').select('farm_id, same_state, same_zone, other_zone'),
      ]);

    const coreFailed = [verifiedFarms, ownedOrAllFarms, farmKycs, products, pools, orders, profiles].find(
      (r) => r.error,
    );
    this.error.set(coreFailed ? friendlyError(coreFailed.error) : '');

    if (!notifications.error) {
      this.notifications.set(
        (notifications.data ?? []).map((n: any) => ({
          id: n.id,
          kind: n.kind,
          title: n.title,
          body: n.body,
          link: n.link,
          readAt: n.read_at ?? null,
          createdAt: n.created_at,
        })),
      );
    } else if (!signedIn) {
      this.notifications.set([]);
    }

    // Optional: if the table isn't there yet, every farm simply uses the default prices.
    const ratesByFarm = new Map<string, any>(
      (deliveryRateRows.error ? [] : (deliveryRateRows.data ?? [])).map((r: any) => [r.farm_id, r]),
    );

    const kycByFarm = new Map<string, any>(
      (farmKycs.data ?? []).map((k: any) => [k.farm_id, k]),
    );
    const mergedFarms = new Map<string, any>();
    for (const f of verifiedFarms.data ?? []) mergedFarms.set(f.id, f);
    for (const f of ownedOrAllFarms.data ?? []) mergedFarms.set(f.id, f);

    const farmRows: any[] = [...mergedFarms.values()];
    const location = new Map(farmRows.map((f) => [f.id, f.location]));

    this.farmers.set(
      farmRows.length
        ? farmRows.map((f) => {
            const kyc = kycByFarm.get(f.id);
            const rates = ratesByFarm.get(f.id);
            return {
              id: f.id,
              ...(rates ? { deliveryRates: deliveryRates(rates) } : {}),
              ownerId: f.owner_id ?? null,
              name: f.name,
              location: f.location,
              status: f.status,
              joined: f.created_at,
              ...(kyc
                ? {
                    nin: kyc.nin,
                    residentialAddress: kyc.residential_address,
                    farmSize: kyc.farm_size,
                    cropProduces: kyc.crop_produces,
                    stateOfOrigin: kyc.state_of_origin,
                    documentUrl: kyc.document_url,
                    verificationNotes: kyc.verification_notes,
                    farmAddress: kyc.farm_address ?? '',
                    addressParts: kyc.address_parts ?? {},
                  }
                : {}),
            };
          })
        : (this.supabase.configured ? [] : MOCK_FARMERS),
    );

    const productRows: any[] = products.data ?? [];
    const cropRows = productRows.filter((p) => p.kind === 'crop');
    this.crops.set(
      cropRows.length
        ? cropRows.map((p) => {
            const image = resolveCropImage(p.image, p.category, p.name);
            const gallery = p.gallery.length
              ? p.gallery.map((g: string) => resolveCropImage(g, p.category, p.name))
              : [image];
            return {
              id: p.id,
              name: p.name,
              category: p.category,
              price: p.price,
              unit: p.unit,
              quantity: Number(p.quantity ?? 0),
              tags: p.tags,
              image,
              gallery,
              origin: location.get(p.farm_id) ?? '',
              description: p.description,
              highlights: p.highlights,
              farmerId: p.farm_id,
              status: p.status,
              createdAt: p.created_at,
              discountPercent: Number(p.discount_percent ?? 0),
              discountEndsAt: p.discount_ends_at ?? null,
            };
          })
        : (this.supabase.configured ? [] : MOCK_CROPS),
    );

    const animalRows = productRows.filter((p) => p.kind === 'livestock' && p.status === 'live');
    this.animals.set(
      animalRows.length
        ? animalRows.map((p) => ({
            id: p.id,
            name: p.name,
            type: p.category,
            price: p.price,
            weight: p.weight,
            yieldKg: Number(p.yield_kg),
            origin: location.get(p.farm_id) ?? '',
            image: p.image,
            gallery: p.gallery.length ? p.gallery : [p.image],
            minShare: p.min_share,
            farmerId: p.farm_id,
          }))
        : (this.supabase.configured ? [] : MOCK_ANIMALS),
    );

    const poolRows: any[] = pools.data ?? [];
    this.pools.set(
      poolRows.length
        ? poolRows.map((p) => ({
            id: p.id,
            animalId: p.product_id,
            name: p.name,
            target: p.target,
            raised: p.raised,
            members: p.members,
            closesIn: timeLeft(p.closes_at),
            status: p.status,
          }))
        : (this.supabase.configured ? [] : MOCK_POOLS),
    );

    const orderRows: any[] = orders.data ?? [];
    this.orders.set(
      orderRows.length
        ? orderRows.map((o) => ({
            id: o.id,
            code: o.code,
            customerId: o.customer_id,
            customerName: o.customer_name,
            farmerId: o.farm_id,
            paymentId: o.payment_id,
            date: o.created_at,
            total: o.total,
            deliveryFee: Number(o.delivery_fee ?? 0),
            status: o.status,
            address: o.address,
            items: (o.order_items ?? []).map((i: any) => ({
              productId: i.product_id,
              poolId: i.pool_id,
              kind: i.kind,
              title: i.title,
              detail: i.detail,
              image: i.kind === 'crop' ? resolveCropImage(i.image, 'Grains', i.title) : i.image,
              unitPrice: i.unit_price,
              qty: i.qty,
            })),
          }))
        : (this.supabase.configured || signedIn ? [] : MOCK_ORDERS),
    );

    const profileRows: any[] = profiles.data ?? [];
    this.profiles.set(
      profileRows.length
        ? profileRows.map((p) => ({
            id: p.id,
            role: p.role,
            name: p.full_name,
            email: p.email,
            phone: p.phone,
            address: p.address,
            status: p.status,
            joined: p.created_at,
          }))
        : (this.supabase.configured ? [] : MOCK_PROFILES),
    );

    this.updatedAt.set(new Date());
    this.lastRefreshAt = Date.now();
    this.loaded.set(true);
  }

  /**
   * Keeps catalogue stock, pools and dashboards fresh while a page is open.
   * Reference-counted so multiple views share one Supabase Realtime channel,
   * a tab-visibility refresh, and a 30s fallback poll.
   * Returns a function that stops watching.
   */
  watch(): () => void {
    const client = this.supabase.client;
    if (!client) return () => {};

    this.watchCount += 1;
    if (this.watchCount === 1) {
      let pending: ReturnType<typeof setTimeout> | undefined;
      const reloadSoon = () => {
        clearTimeout(pending);
        pending = setTimeout(() => void this.refresh(), 300);
      };
      const refreshIfStale = () => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (Date.now() - this.lastRefreshAt >= 2000) {
          void this.refresh();
        }
      };

      const channel = client
        .channel('store-live')
        .on('postgres_changes', { event: '*', schema: 'public' }, reloadSoon)
        .subscribe((status) => this.live.set(status === 'SUBSCRIBED'));
      const timer = setInterval(() => {
        if (typeof document === 'undefined' || !document.hidden) void this.refresh();
      }, 30_000);

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', refreshIfStale);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', refreshIfStale);
      }

      this.stopSharedWatch = () => {
        clearTimeout(pending);
        clearInterval(timer);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', refreshIfStale);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', refreshIfStale);
        }
        this.live.set(false);
        void client.removeChannel(channel);
      };
    }

    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.watchCount = Math.max(0, this.watchCount - 1);
      if (this.watchCount === 0) {
        this.stopSharedWatch?.();
        this.stopSharedWatch = null;
      }
    };
  }

  /* ----------------------------- Lookups ----------------------------- */

  farmerName(id: string): string {
    return this.farmers().find((f) => f.id === id)?.name ?? 'Unknown farm';
  }

  profileName(id: string | null): string {
    return this.profiles().find((p) => p.id === id)?.name || 'N/A';
  }

  /* ------------------------- Changing things ------------------------- */

  /**
   * Runs one change against the database, then reloads. Returns an error
   * message, or null if it worked. The database checks every change
   * against its security rules, so a refusal here is expected behaviour
   * when someone tries something they are not allowed to do.
   */
  private async change(
    action: (client: NonNullable<Supabase['client']>) => PromiseLike<{ error: unknown }>,
  ): Promise<string | null> {
    const client = this.supabase.client;
    if (!client) return 'The server is not set up yet.';
    const { error } = await action(client);
    const message = error ? friendlyError(error) : null;
    this.error.set(message ?? '');
    if (!message) await this.refresh();
    return message;
  }

  /**
   * Asks the server to send any emails the last change queued (order
   * delivered, new review, stock alerts, new produce). Fire-and-forget: the
   * emails are already safely queued in the database, so a failure here only
   * delays them until the next call.
   */
  private flushEmails(): void {
    const client = this.supabase.client;
    if (!client || !this.auth.userId()) return;
    client.functions.invoke('send-notifications', { body: {} }).catch(() => undefined);
  }

  /**
   * Saves the farm's own delivery prices. The database only lets a farmer
   * change their own farm's prices, each between ₦0 and ₦100,000.
   */
  async saveDeliveryRates(farmId: string, raw: DeliveryRates): Promise<string | null> {
    const rates = deliveryRates({ same_state: raw.sameState, same_zone: raw.sameZone, other_zone: raw.otherZone });
    if (rates.sameState !== raw.sameState || rates.sameZone !== raw.sameZone || rates.otherZone !== raw.otherZone) {
      return 'Each delivery price must be a whole number from ₦0 to ₦100,000.';
    }
    this.farmers.update((list) => list.map((f) => (f.id === farmId ? { ...f, deliveryRates: rates } : f)));
    const client = this.supabase.client;
    if (!client || !isUuid(farmId)) return null;
    return this.change((c) =>
      c.from('farm_delivery_rates').upsert(
        {
          farm_id: farmId,
          same_state: rates.sameState,
          same_zone: rates.sameZone,
          other_zone: rates.otherZone,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'farm_id' },
      ),
    );
  }

  /** A farmer's new listing waits for admin approval (the database enforces this). */
  addProduct(farmId: string, rawForm: ProductForm): Promise<string | null> {
    const form = cleanProductForm(rawForm);
    if (form.name.length < 2) return Promise.resolve('Enter a product name.');
    const farm = this.farmers().find((f) => f.id === farmId);
    if (!farm) {
      return Promise.resolve('Farm record not found.');
    }
    if (!isFarmerVerified(farm)) {
      const errors = getFarmerVerificationErrors(farm);
      return Promise.resolve(
        `Cannot list produce: NIN and farm verification are compulsory before listing. ${errors.join(' ')}`,
      );
    }

    const quantity = Math.max(0, Math.floor(form.quantity ?? 0));
    const image = form.image || defaultCropImage(form.category, form.name);
    const newCrop: Crop = {
      id: `crop-${Date.now()}`,
      name: form.name,
      category: form.category,
      price: form.price,
      unit: form.unit,
      quantity,
      description: form.description,
      image,
      gallery: [image],
      discountPercent: form.discountPercent ?? 0,
      discountEndsAt: discountColumns(form).discount_ends_at,
      origin: farm.location || 'Verified Nigerian Farm',
      highlights: ['Fresh harvest', 'Harvested to order'],
      tags: ['New Harvest'],
      farmerId: farmId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.crops.update((list) => [newCrop, ...list]);
    const client = this.supabase.client;
    if (!client) return Promise.resolve(null);
    return this.change((c) =>
      c.from('products').insert({
        farm_id: farmId,
        kind: 'crop',
        name: form.name,
        category: form.category,
        price: form.price,
        unit: form.unit,
        quantity,
        description: form.description,
        image,
        ...(form.image ? { gallery: [form.image] } : {}),
        ...discountColumns(form),
      }),
    );
  }

  /**
   * Uploads an already-shrunk produce photo to the farm's own folder and
   * returns its public URL. The bucket only accepts small images, and only
   * into the signed-in farmer's folder.
   */
  async uploadProductImage(farmId: string, photo: Blob): Promise<{ url?: string; error?: string }> {
    const client = this.supabase.client;
    // Preview mode has no storage: keep the photo in memory for this session.
    if (!client) return { url: URL.createObjectURL(photo) };
    if (!isUuid(farmId)) return { error: 'Farm record not found.' };

    const ext = photo.type === 'image/webp' ? 'webp' : photo.type === 'image/png' ? 'png' : 'jpg';
    const random = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    const path = `${farmId}/${Date.now()}-${random}.${ext}`;

    const { error } = await client.storage.from('product-images').upload(path, photo, {
      contentType: photo.type,
      cacheControl: '31536000',
      upsert: false,
    });
    if (error) {
      return {
        error: /size|exceed|too large|413/i.test(error.message)
          ? 'That photo is still too large. Please choose a smaller one.'
          : /row-level security|unauthorized|403/i.test(error.message)
            ? 'You can only upload photos for your own farm.'
            : friendlyError(error),
      };
    }
    return { url: client.storage.from('product-images').getPublicUrl(path).data.publicUrl };
  }

  /** Deletes a farmer-uploaded photo (e.g. after it was replaced). Best effort. */
  async deleteProductImage(url: string | undefined): Promise<void> {
    const client = this.supabase.client;
    if (!client || !url) return;
    const at = url.indexOf(PRODUCT_IMAGE_PATH);
    if (at < 0) return; // a built-in photo, not one of ours
    const path = decodeURIComponent(url.slice(at + PRODUCT_IMAGE_PATH.length).split('?')[0]);
    await client.storage.from('product-images').remove([path]).catch(() => undefined);
  }

  updateProduct(id: string, rawForm: ProductForm, wasRejected: boolean) {
    const form = cleanProductForm(rawForm);
    if (form.name.length < 2) return Promise.resolve('Enter a product name.');
    const quantity = Math.max(0, Math.floor(form.quantity ?? 0));
    const existing = this.crops().find((c) => c.id === id);
    const resolved =
      !form.image && existing ? resolveCropImage(existing.image, form.category, form.name) : undefined;
    const nextImage = form.image || (resolved && resolved !== existing?.image ? resolved : undefined);
    this.crops.update((list) =>
      list.map((c) =>
        c.id === id
          ? {
              ...c,
              name: form.name,
              category: form.category,
              price: form.price,
              unit: form.unit,
              quantity,
              description: form.description,
              ...(nextImage ? { image: nextImage, gallery: [nextImage] } : {}),
              discountPercent: form.discountPercent ?? 0,
              discountEndsAt: discountColumns(form).discount_ends_at,
              status: wasRejected ? 'pending' : c.status,
            }
          : c,
      ),
    );
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return Promise.resolve(null);
    return this.change((c) =>
      c
        .from('products')
        .update({
          name: form.name,
          category: form.category,
          price: form.price,
          unit: form.unit,
          quantity,
          description: form.description,
          ...(nextImage ? { image: nextImage, gallery: [nextImage] } : {}),
          ...discountColumns(form),
          // An edited listing that was rejected goes back for another review.
          ...(wasRejected ? { status: 'pending' } : {}),
        })
        .eq('id', id),
    );
  }

  /** Quick inline update for product stock quantity. */
  async updateStock(id: string, quantity: number): Promise<string | null> {
    const qty = Math.floor(sanitizeNumber(quantity, 0, 1_000_000));
    // Optimistically update local crop list
    this.crops.update((crops) =>
      crops.map((c) => (c.id === id ? { ...c, quantity: qty } : c)),
    );
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return null;
    return this.change((c) => c.from('products').update({ quantity: qty }).eq('id', id));
  }

  setProductStatus(id: string, status: ProductStatus) {
    this.crops.update((list) =>
      list.map((c) => (c.id === id ? { ...c, status } : c)),
    );
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return Promise.resolve(null);
    return this.change((c) => c.from('products').update({ status }).eq('id', id)).then((err) => {
      if (!err && status === 'live') this.flushEmails();
      return err;
    });
  }

  deleteProduct(id: string) {
    const image = this.crops().find((c) => c.id === id)?.image;
    this.crops.update((list) => list.filter((c) => c.id !== id));
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return Promise.resolve(null);
    return this.change((c) => c.from('products').delete().eq('id', id)).then(async (err) => {
      // Free the listing's uploaded photo (built-in photos are left alone).
      if (!err) await this.deleteProductImage(image);
      return err;
    });
  }

  async setFarmerStatus(id: string, status: FarmerStatus, rawNotes?: string): Promise<string | null> {
    const notes = rawNotes === undefined ? undefined : sanitizeText(rawNotes, 1000);
    const targetFarmer = this.farmers().find((f) => f.id === id);
    if (status === 'verified') {
      const errors = getFarmerVerificationErrors(targetFarmer);
      if (errors.length > 0) {
        return `Cannot verify farm: NIN and full verification dossier are compulsory. ${errors.join(' ')}`;
      }
    }

    this.farmers.update((list) =>
      list.map((f) =>
        f.id === id ? { ...f, status, verificationNotes: notes ?? f.verificationNotes } : f,
      ),
    );

    const client = this.supabase.client;
    if (!client) return null;

    const err = await this.change((c) => c.from('farms').update({ status }).eq('id', id));
    if (err) {
      await this.refresh();
      return err;
    }

    if (notes !== undefined) {
      const { error: notesError } = await client
        .from('farm_kyc')
        .upsert({ farm_id: id, verification_notes: notes }, { onConflict: 'farm_id' });
      if (notesError) {
        const message = friendlyError(notesError);
        this.error.set(message);
        await this.refresh();
        return message;
      }
      await this.refresh();
    }
    return null;
  }

  async submitFarmerVerification(
    id: string,
    rawData: {
      nin: string;
      residentialAddress: string;
      location: string;
      farmSize: string;
      cropProduces: string;
      stateOfOrigin: string;
      documentUrl?: string;
      farmAddress?: string;
      addressParts?: { home?: AddressParts; farm?: AddressParts };
    },
  ) {
    const cleanParts = (p?: AddressParts): AddressParts | undefined =>
      p && {
        street: sanitizeText(p.street, 115),
        landmark: sanitizeText(p.landmark, 60),
        city: sanitizeText(p.city, 50),
        lga: sanitizeText(p.lga, 40),
        state: sanitizeText(p.state, 20),
      };
    const addressParts = rawData.addressParts && {
      home: cleanParts(rawData.addressParts.home),
      farm: cleanParts(rawData.addressParts.farm),
    };
    const data = {
      farmAddress: sanitizeText(rawData.farmAddress ?? '', 300),
      addressParts,
      nin: rawData.nin.replace(/\D/g, '').slice(0, 20),
      residentialAddress: sanitizeText(rawData.residentialAddress, 300),
      location: sanitizeText(rawData.location, 160),
      farmSize: sanitizeText(rawData.farmSize, 100),
      cropProduces: sanitizeText(rawData.cropProduces, 300),
      stateOfOrigin: sanitizeText(rawData.stateOfOrigin, 60),
      documentUrl: sanitizeUrl(rawData.documentUrl).slice(0, 500),
    };
    this.farmers.update((list) =>
      list.map((f) =>
        f.id === id
          ? {
              ...f,
              ...data,
              status: 'pending' as FarmerStatus,
            }
          : f,
      ),
    );
    const client = this.supabase.client;
    if (!client) return null;

    const kycRow: Record<string, unknown> = {
      farm_id: id,
      nin: data.nin,
      residential_address: data.residentialAddress,
      farm_size: data.farmSize,
      crop_produces: data.cropProduces,
      state_of_origin: data.stateOfOrigin,
      document_url: data.documentUrl ?? '',
      farm_address: data.farmAddress,
      address_parts: data.addressParts ?? {},
    };

    const { error: kycError } = await client
      .from('farm_kyc')
      .upsert(kycRow, { onConflict: 'farm_id' });
    if (kycError) {
      const message = friendlyError(kycError);
      this.error.set(message);
      await this.refresh();
      return message;
    }

    const err = await this.change((c) => c.from('farms').update({ location: data.location }).eq('id', id));
    if (err) await this.refresh();
    return err;
  }

  updateFarm(id: string, rawName: string, rawLocation: string) {
    const name = sanitizeText(rawName, 120);
    const location = sanitizeText(rawLocation, 160);
    if (name.length < 2) return Promise.resolve('Enter your farm name.');
    return this.change((c) => c.from('farms').update({ name, location }).eq('id', id));
  }

  setCustomerStatus(id: string, status: Profile['status']) {
    return this.change((c) => c.from('profiles').update({ status }).eq('id', id));
  }

  /**
   * Saves my name, phone and address. Pass `rawParts` to save the address field
   * by field; the one-line `address` is then built from them.
   */
  async updateMyProfile(
    rawName: string,
    rawPhone: string,
    rawAddress: string,
    rawParts?: AddressParts,
  ): Promise<string | null> {
    const name = sanitizeText(rawName, 120);
    const phone = cleanNgPhone(rawPhone);
    if (phone && !isNgPhone(phone)) return NG_PHONE_ERROR;
    const parts: AddressParts | undefined = rawParts && {
      street: sanitizeText(rawParts.street, 115),
      landmark: sanitizeText(rawParts.landmark, 60),
      city: sanitizeText(rawParts.city, 50),
      lga: sanitizeText(rawParts.lga, 40),
      state: sanitizeText(rawParts.state, 20),
    };
    const address = sanitizeText(parts ? formatAddress(parts) : rawAddress, 300);
    const id = this.auth.userId();
    if (!id) return 'Please sign in first.';
    this.profiles.update((list) =>
      list.map((p) => (p.id === id ? { ...p, name, phone, address, addressParts: parts ?? p.addressParts } : p)),
    );
    const current = this.auth.profile();
    if (current && current.id === id) {
      this.auth.profile.set({ ...current, name, phone, address, addressParts: parts ?? current.addressParts });
    }
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return null;
    const row: Record<string, string> = { full_name: name, phone, address };
    if (parts) {
      Object.assign(row, {
        address_street: parts.street,
        address_landmark: parts.landmark,
        address_city: parts.city,
        address_lga: parts.lga,
        address_state: parts.state,
      });
    }
    let error = await this.change((c) => c.from('profiles').update(row).eq('id', id));
    // Before the structured-address migration has run, those columns don't
    // exist yet: still save the one-line address rather than failing.
    if (error && parts && /address_(street|landmark|city|lga|state)|schema cache|column/i.test(error)) {
      error = await this.change((c) =>
        c.from('profiles').update({ full_name: name, phone, address }).eq('id', id),
      );
    }
    if (!error) await this.auth.reloadProfile();
    return error;
  }

  /** Moves an order along. The database only allows the steps your role may take. */
  advanceOrder(id: string, status: OrderStatus) {
    if (!isUuid(id)) {
      this.orders.update((list) =>
        list.map((o) => (o.id === id ? { ...o, status } : o)),
      );
      this.error.set('');
      return Promise.resolve(null);
    }
    return this.change((c) => c.rpc('advance_order', { p_order_id: id, p_status: status })).then((err) => {
      if (!err && status === 'Delivered') this.flushEmails();
      return err;
    });
  }

  removePool(id: string) {
    return this.change((c) => c.from('pools').delete().eq('id', id));
  }

  /* ----------------------------- Payments ---------------------------- */

  /** Calls one of our edge functions and unwraps its `{ error }` message. */
  private async callFunction<T>(
    name: string,
    body: unknown,
  ): Promise<{ data?: T; error?: string; status?: number }> {
    const client = this.supabase.client;
    if (!client) return { error: 'The server is not set up yet.' };
    const { data, error } = await client.functions.invoke(name, { body: body as object });
    if (!error) return { data: data as T };
    const context = (error as { context?: Response }).context;
    const status = context?.status;
    try {
      const details = await context?.json();
      const serverMsg = details?.error ?? details?.message ?? details?.msg;
      if (serverMsg) return { error: String(serverMsg), status };
    } catch {
      // The response was not JSON; fall through to the generic message.
    }
    if (status === 401) {
      return { error: 'Your session has expired. Please sign in to continue.', status };
    }
    return { error: friendlyError(error), status };
  }

  /**
   * Sends the basket to the server, which prices it from the database,
   * creates the orders and returns a Paystack payment page to go to.
   * Only ids and quantities are sent — never prices.
   */
  checkout(
    items: CartItem[],
    /** The total the basket showed. The server refuses to charge a different amount. */
    expectedTotal?: number,
  ): Promise<{ data?: { authorizationUrl: string; reference: string }; error?: string }> {
    if (!this.supabase.client) {
      // Demo mode has no backend: decrement in-memory stock so the remaining counter updates immediately.
      for (const item of items) {
        if (item.kind === 'crop') {
          const crop = this.crops().find((c) => c.id === item.productId);
          const unit = crop?.unit ?? 'kg';
          const needed = unitsFromOption(item.option, item.qty, unit);
          this.crops.update((crops) =>
            crops.map((c) =>
              c.id === item.productId
                ? { ...c, quantity: Math.max(0, c.quantity - needed) }
                : c,
            ),
          );
        }
      }

      const orderId = `ord-${Math.floor(1000 + Math.random() * 9000)}`;
      const orderCode = `FD-${Math.floor(1000 + Math.random() * 9000)}`;
      const user = this.auth.profile() ?? this.profiles()[3] ?? MOCK_PROFILES[3];
      const newOrder: Order = {
        id: orderId,
        code: orderCode,
        customerId: user.id,
        customerName: user.name,
        farmerId: items[0]?.kind === 'pool' ? 'f-sahel' : (this.crops().find((c) => c.id === items[0]?.productId)?.farmerId ?? 'f-plateau'),
        date: new Date().toISOString(),
        status: 'Placed',
        total: items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0),
        address: user.address,
        items: items.map((i) => ({
          productId: i.productId,
          poolId: i.poolId ?? null,
          kind: i.kind,
          title: i.title,
          detail: i.detail,
          image: i.image,
          unitPrice: i.unitPrice,
          qty: i.qty,
        })),
      };
      this.orders.update((list) => [newOrder, ...list]);
      const ref = `DEMO-${Date.now()}`;
      return Promise.resolve({
        data: {
          authorizationUrl: `/payment/callback?reference=${ref}&status=success`,
          reference: ref,
        },
      });
    }

    return this.callFunction<{ authorizationUrl: string; reference: string }>('checkout', {
      items: items.map((item) => ({
        kind: item.kind,
        productId: item.productId,
        option: item.option,
        qty: item.qty,
        poolId: item.poolId,
        amount: item.kind === 'pool' ? item.unitPrice : undefined,
      })),
      expectedTotal,
    });
  }

  /** Asks the server to confirm with Paystack that a payment went through. */
  verifyPayment(
    reference: string,
  ): Promise<{ data?: { status: 'success' | 'pending' | 'failed' }; error?: string; status?: number }> {
    if (!this.supabase.client || reference.startsWith('DEMO-')) {
      return Promise.resolve({ data: { status: 'success' as const } });
    }
    return this.callFunction<{ status: 'success' | 'pending' | 'failed' }>('verify-payment', {
      reference,
    });
  }

  /**
   * Re-checks the signed-in customer's recent pending payments against Paystack
   * so orders stuck on "Awaiting payment" recover automatically on login.
   */
  async reconcilePendingPayments(): Promise<number> {
    const client = this.supabase.client;
    const uid = this.auth.userId();
    if (!client || !uid) return 0;

    const { data: pending, error } = await client
      .from('payments')
      .select('reference')
      .eq('customer_id', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(5);
    if (error || !pending?.length) return 0;

    let confirmed = 0;
    for (const row of pending) {
      if (!row.reference) continue;
      const res = await this.verifyPayment(row.reference);
      if (res.data?.status === 'success') confirmed += 1;
    }
    if (confirmed > 0) {
      await this.refresh();
    }
    return confirmed;
  }

  /* ----------------------------- Reviews ----------------------------- */

  /** Reviews for the given products, newest first. With no ids, all reviews. */
  async loadReviews(productIds?: string[]): Promise<Review[]> {
    const client = this.supabase.client;
    if (client) {
      await this.auth.ready;
    }
    const columns = this.auth.userId()
      ? 'id, product_id, customer_id, author_name, rating, comment, created_at'
      : 'id, product_id, author_name, rating, comment, created_at';
    let list: Review[] = [];
    if (client && productIds && productIds.length > 0) {
      let query = client.from('reviews').select(columns).order('created_at', { ascending: false });
      query = query.in('product_id', productIds);
      const { data, error } = await query.limit(200);
      if (error) {
        this.error.set(friendlyError(error));
      } else {
        list = (data ?? []).map(toReview);
      }
    } else if (client && !productIds) {
      const { data, error } = await client
        .from('reviews')
        .select(columns)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) {
        this.error.set(friendlyError(error));
      } else {
        list = (data ?? []).map(toReview);
      }
    }
    if (list.length === 0 && !this.supabase.configured) {
      list = productIds
        ? MOCK_REVIEWS.filter((r) => productIds.includes(r.productId))
        : MOCK_REVIEWS;
    }
    return list;
  }

  /**
   * Adds or updates my review. The database refuses it unless I have a
   * delivered order containing this product.
   */
  async saveReview(productId: string, rawRating: number, rawComment: string): Promise<string | null> {
    const rating = Math.round(sanitizeNumber(rawRating, 1, 5));
    const comment = sanitizeText(rawComment, 1000);
    if (!isUuid(productId)) return 'This product cannot be reviewed.';
    const client = this.supabase.client;
    const customerId = this.auth.userId();
    if (!client || !customerId) return 'Please sign in first.';
    const { error } = await client
      .from('reviews')
      .upsert(
        { product_id: productId, customer_id: customerId, rating, comment },
        { onConflict: 'product_id,customer_id' },
      );
    if (!error) return null;
    return /row-level security/i.test(error.message)
      ? 'You can only review a product after an order containing it has been delivered.'
      : friendlyError(error);
  }

  async deleteReview(id: string): Promise<string | null> {
    const client = this.supabase.client;
    if (!client) return 'The server is not set up yet.';
    const { error } = await client.from('reviews').delete().eq('id', id);
    return error ? friendlyError(error) : null;
  }

  async markNotificationRead(id: string): Promise<void> {
    const now = new Date().toISOString();
    this.notifications.update((list) =>
      list.map((n) => (n.id === id && !n.readAt ? { ...n, readAt: now } : n)),
    );
    const client = this.supabase.client;
    if (!client || !isUuid(id)) return;
    await client.from('notifications').update({ read_at: now }).eq('id', id).is('read_at', null);
  }

  async markAllNotificationsRead(): Promise<void> {
    const now = new Date().toISOString();
    const unreadIds = this.notifications()
      .filter((n) => !n.readAt)
      .map((n) => n.id);
    if (unreadIds.length === 0) return;
    this.notifications.update((list) => list.map((n) => (n.readAt ? n : { ...n, readAt: now })));
    const client = this.supabase.client;
    const userId = this.auth.userId();
    if (!client || !userId || !isUuid(userId)) return;
    await client
      .from('notifications')
      .update({ read_at: now })
      .eq('user_id', userId)
      .is('read_at', null);
  }
}

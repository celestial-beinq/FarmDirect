import { DatePipe } from '@angular/common';
import { Component, HostListener, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AddressParts,
  EMPTY_ADDRESS,
  NIGERIAN_STATES,
  ORDER_STATUSES,
  Order,
  OrderStatus,
  formatAddress,
  Review,
  getFarmerVerificationErrors,
  isFarmerVerified,
  tone,
} from '../../core/accounts';
import { AuthService } from '../../core/auth.service';
import { CROP_CATEGORIES, Crop, UNIT_PLURALS, cropDiscount, newestFirst, photo } from '../../core/data';
import {
  DELIVERY_BAND_LABEL,
  DELIVERY_FEES,
  type DeliveryBand,
  type DeliveryRates,
  MAX_FARMER_DISCOUNT,
  NIGERIAN_STATES_FOR_DELIVERY,
  applyDiscount,
  deliveryFee,
  detectState,
  MAX_DELIVERY_FEE,
  zoneOf,
} from '../../../../supabase/functions/_shared/pricing';
import { ImageResizeError, MAX_UPLOAD_BYTES, compressImage } from '../../core/image-resize';
import { sanitizeNumber, sanitizeText, sanitizeUrl } from '../../core/sanitizer';
import { ProductForm, StoreService } from '../../core/store.service';
import { Icon } from '../../shared/icon';
import { NairaPipe, PhotoPipe } from '../../shared/pipes';
import { DashShell, DashTab } from './dash-shell';
import { Insights } from './insights';
import { LGAS_BY_STATE } from '../../core/nigeria-lgas';
import { AddressFields } from '../../shared/address-fields';
import { SuccessToast } from '../../shared/success-toast';
import { DashSettings } from './settings';
import { SettingsService } from '../../core/settings.service';

/** Today's date in Nigeria (WAT) as YYYY-MM-DD, for the discount end-date picker. */
function todayWat(): string {
  return new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
}

/** A stored discount end (ISO timestamp) as the WAT calendar date shown in the picker. */
function watDate(iso: string | null | undefined): string {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? new Date(t + 3_600_000).toISOString().slice(0, 10) : '';
}

const EMPTY_FORM: ProductForm = {
  name: '',
  category: 'Vegetables',
  price: 0,
  unit: 'kg',
  quantity: 10,
  description: '',
  discountPercent: 0,
  discountEndsOn: '',
};

@Component({
  selector: 'app-farmer-dashboard',
  imports: [RouterLink, DatePipe, NairaPipe, PhotoPipe, Icon, DashShell, Insights, DashSettings, AddressFields, SuccessToast],
  templateUrl: './farmer.html',
})
export class FarmerDashboard {
  private readonly auth = inject(AuthService);
  protected readonly store = inject(StoreService);

  /** The open tab, from "?tab=..." in the URL. */
  readonly tab = input<string>();
  protected readonly active = computed(() => {
    const t = this.tab();
    if (t === 'reports') return 'analytics';
    return t ?? 'overview';
  });

  protected readonly categories = CROP_CATEGORIES;
  protected readonly units = Object.keys(UNIT_PLURALS);
  protected readonly nigerianStates = NIGERIAN_STATES;
  protected readonly tone = tone;

  /** My farm. */
  protected readonly me = computed(() =>
    this.store.farmers().find((f) => f.ownerId === this.auth.userId()),
  );
  protected readonly suspended = computed(() => this.auth.profile()?.status === 'suspended');

  protected readonly products = computed(() => {
    const farmId = this.me()?.id;
    if (!farmId) return [];
    return newestFirst(
      this.store.crops().filter((p) => p.farmerId === farmId),
      (p) => p.createdAt,
    );
  });
  /** Paid orders for my farm, newest first. */
  protected readonly orders = computed(() => {
    const farmId = this.me()?.id;
    if (!farmId) return [];
    return newestFirst(
      this.store.orders().filter((o) => o.farmerId === farmId && o.status !== 'Awaiting payment'),
      (o) => o.date,
    );
  });
  /** Orders that still need something from me. */
  protected readonly toFulfil = computed(() =>
    this.orders().filter((o) => o.status === 'Placed' || o.status === 'Confirmed'),
  );

  protected readonly liveCount = computed(
    () => this.products().filter((p) => p.status === 'live').length,
  );
  protected readonly pendingCount = computed(
    () => this.products().filter((p) => p.status === 'pending').length,
  );
  /** Below this many units a listing counts as low stock (set in Settings). */
  protected readonly lowStockThreshold = inject(SettingsService).lowStockThreshold;
  /** Produce items under the farmer's low-stock level. */
  protected readonly lowStockItems = computed(() =>
    this.products().filter((p) => p.quantity < this.lowStockThreshold()),
  );
  /** Produce items that have run out of stock (quantity === 0) */
  protected readonly outOfStockItems = computed(() =>
    this.products().filter((p) => p.quantity <= 0),
  );

  /* ---- My Produce Pagination (15 items per page) ---- */
  protected readonly PRODUCT_PAGE_SIZE = 15;
  private readonly productPageWanted = signal(1);
  protected readonly productPageCount = computed(() =>
    Math.max(1, Math.ceil(this.products().length / this.PRODUCT_PAGE_SIZE)),
  );
  protected readonly productPage = computed(() =>
    Math.min(this.productPageWanted(), this.productPageCount()),
  );
  protected readonly productPageStart = computed(() => (this.productPage() - 1) * this.PRODUCT_PAGE_SIZE);
  protected readonly pagedProducts = computed(() =>
    this.products().slice(this.productPageStart(), this.productPageStart() + this.PRODUCT_PAGE_SIZE),
  );
  protected readonly productPageNumbers = computed(() => {
    const first = Math.max(1, Math.min(this.productPage() - 2, this.productPageCount() - 4));
    const length = Math.min(5, this.productPageCount());
    return Array.from({ length }, (_, i) => first + i);
  });
  protected goToProductPage(p: number): void {
    this.productPageWanted.set(p);
  }

  /* ---- Orders tab: search, filter, expand & pagination ---- */
  protected readonly farmerOrderStatuses = ORDER_STATUSES.filter(
    (s) => s !== 'Awaiting payment',
  );
  protected readonly orderSearch = signal('');
  protected readonly orderStatusFilter = signal<'all' | OrderStatus>('all');
  protected readonly orderDatePreset = signal<'all' | 'today' | '7days' | '30days' | 'custom'>(
    'all',
  );
  protected readonly orderDateFrom = signal('');
  protected readonly orderDateTo = signal('');
  protected readonly expandedOrderId = signal<string | null>(null);

  protected readonly orderPageSizes = [5, 10, 15, 25];
  protected readonly orderPageSize = signal(10);
  private readonly orderPageWanted = signal(1);

  protected readonly hasActiveOrderFilters = computed(() => {
    return (
      Boolean(this.orderSearch().trim()) ||
      this.orderStatusFilter() !== 'all' ||
      this.orderDatePreset() !== 'all' ||
      Boolean(this.orderDateFrom()) ||
      Boolean(this.orderDateTo())
    );
  });

  protected readonly matchingOrders = computed(() => {
    const list = this.orders();
    const search = this.orderSearch().trim().toLowerCase();
    const status = this.orderStatusFilter();
    const preset = this.orderDatePreset();
    const from = this.orderDateFrom();
    const to = this.orderDateTo();
    const now = Date.now();
    const dayMs = 86400000;

    return list.filter((order) => {
      if (status !== 'all' && order.status !== status) return false;

      if (search) {
        const customer = (order.customerName || 'Customer').toLowerCase();
        const code = order.code.toLowerCase();
        const address = order.address.toLowerCase();
        const items = order.items.map((i) => i.title.toLowerCase()).join(' ');
        if (
          !code.includes(search) &&
          !customer.includes(search) &&
          !address.includes(search) &&
          !items.includes(search)
        ) {
          return false;
        }
      }

      if (preset !== 'all') {
        const orderTime = new Date(order.date).getTime();
        const orderDateStr = order.date.slice(0, 10);
        if (preset === 'today') {
          if (orderDateStr !== new Date().toISOString().slice(0, 10)) return false;
        } else if (preset === '7days') {
          if (orderTime < now - 7 * dayMs) return false;
        } else if (preset === '30days') {
          if (orderTime < now - 30 * dayMs) return false;
        } else if (preset === 'custom') {
          if (from && orderDateStr < from) return false;
          if (to && orderDateStr > to) return false;
        }
      }

      return true;
    });
  });

  protected readonly orderPageCount = computed(() =>
    Math.max(1, Math.ceil(this.matchingOrders().length / this.orderPageSize())),
  );
  protected readonly orderPage = computed(() =>
    Math.min(this.orderPageWanted(), this.orderPageCount()),
  );
  protected readonly orderPageStart = computed(
    () => (this.orderPage() - 1) * this.orderPageSize(),
  );
  protected readonly pagedOrders = computed(() =>
    this.matchingOrders().slice(
      this.orderPageStart(),
      this.orderPageStart() + this.orderPageSize(),
    ),
  );
  protected readonly orderPageNumbers = computed(() => {
    const total = this.orderPageCount();
    const current = this.orderPage();
    const first = Math.max(1, Math.min(current - 2, total - 4));
    const length = Math.min(5, total);
    return Array.from({ length }, (_, i) => first + i);
  });

  protected setOrderSearch(val: string): void {
    this.orderSearch.set(val);
    this.orderPageWanted.set(1);
  }

  protected setOrderStatusFilter(val: 'all' | OrderStatus): void {
    this.orderStatusFilter.set(val);
    this.orderPageWanted.set(1);
  }

  protected setOrderDatePreset(val: 'all' | 'today' | '7days' | '30days' | 'custom'): void {
    this.orderDatePreset.set(val);
    if (val !== 'custom') {
      this.orderDateFrom.set('');
      this.orderDateTo.set('');
    }
    this.orderPageWanted.set(1);
  }

  protected setOrderDateFrom(val: string): void {
    this.orderDateFrom.set(val);
    this.orderDatePreset.set('custom');
    this.orderPageWanted.set(1);
  }

  protected setOrderDateTo(val: string): void {
    this.orderDateTo.set(val);
    this.orderDatePreset.set('custom');
    this.orderPageWanted.set(1);
  }

  protected setOrderPageSize(val: string | number): void {
    this.orderPageSize.set(Number(val));
    this.orderPageWanted.set(1);
  }

  protected goToOrderPage(p: number): void {
    this.orderPageWanted.set(p);
  }

  /** The order shown in the details pop-up, if any. */
  protected readonly selectedOrder = computed(() => {
    const id = this.expandedOrderId();
    return id ? (this.orders().find((o) => o.id === id) ?? null) : null;
  });

  protected closeOrderDetails(): void {
    this.expandedOrderId.set(null);
  }

  /** Escape closes the order details pop-up. */
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeOrderDetails();
  }

  protected resetOrderFilters(): void {
    this.orderSearch.set('');
    this.orderStatusFilter.set('all');
    this.orderDatePreset.set('all');
    this.orderDateFrom.set('');
    this.orderDateTo.set('');
    this.orderPageWanted.set(1);
  }

  protected itemsSummary(order: Order): string {
    if (!order.items.length) return 'No items';
    const first = order.items[0].title;
    if (order.items.length === 1) return first;
    return `${first} + ${order.items.length - 1} more`;
  }

  protected itemsTooltip(order: Order): string {
    return order.items.map((i) => `${i.title} (${i.qty}×)`).join(', ');
  }
  protected readonly sales = computed(() =>
    this.orders()
      .filter((o) => o.status !== 'Cancelled')
      .reduce((sum, o) => sum + o.total, 0),
  );
  protected readonly delivered = computed(() =>
    this.orders()
      .filter((o) => o.status === 'Delivered')
      .reduce((sum, o) => sum + o.total, 0),
  );

  /* ---- Delivery price list (same rules the checkout charges) ---- */
  /** Where buyers' delivery fees are measured from. */
  private readonly farmLocationText = computed(() => {
    const me = this.me();
    // The public farm location: the same value buyers' baskets and checkout use.
    return me?.location ?? '';
  });
  protected readonly farmState = computed(() => detectState(this.farmLocationText()));
  protected readonly farmZone = computed(() => zoneOf(this.farmState()));
  /** The farm's delivery prices: its own, or the marketplace defaults. */
  protected readonly farmRates = computed<DeliveryRates>(() => this.me()?.deliveryRates ?? { ...DELIVERY_FEES });
  protected readonly usingDefaultRates = computed(() => !this.me()?.deliveryRates);
  protected readonly maxDeliveryFee = computed(() => this.farmRates().otherZone);
  protected readonly deliveryFeeCap = MAX_DELIVERY_FEE;
  protected readonly defaultRates = DELIVERY_FEES;

  /** Unsaved edits to the delivery prices (null = showing the saved prices). */
  protected readonly ratesDraft = signal<DeliveryRates | null>(null);
  protected readonly ratesSaving = signal(false);
  protected readonly ratesMessage = signal<{ ok: boolean; text: string } | null>(null);
  /** Bumped on every successful save to play the animated "saved" toast. */
  protected readonly ratesPulse = signal(0);
  /** The prices shown in the price boxes: unsaved edits, or what is saved. */
  protected readonly shownRates = computed(() => this.ratesDraft() ?? this.farmRates());
  /** True when the boxes differ from the saved prices, to show Save / Cancel. */
  protected readonly ratesDirty = computed(() => {
    const draft = this.ratesDraft();
    const saved = this.farmRates();
    return !!draft && (Object.keys(saved) as DeliveryBand[]).some((b) => draft[b] !== saved[b]);
  });
  protected readonly ratesAreDefault = computed(() => {
    const shown = this.shownRates();
    return (Object.keys(DELIVERY_FEES) as DeliveryBand[]).every((b) => shown[b] === DELIVERY_FEES[b]);
  });
  /** Every state and FCT, alphabetically, tagged with the price band a buyer there falls in. */
  protected readonly stateMap = computed(() => {
    const from = this.farmLocationText();
    const home = this.farmState();
    return NIGERIAN_STATES_FOR_DELIVERY.map((s) => ({
      name: s === 'FCT' ? 'FCT (Abuja)' : s,
      band: deliveryFee(from, s).band,
      home: s === home,
    }));
  });

  /** Short "where" line for a price tile: "Lagos", "Ekiti, Ogun +3", or "31 states". */
  protected bandSummary(states: readonly string[]): string {
    if (states.length === 0) return 'No locations';
    if (states.length > 6) return `${states.length} states`;
    if (states.length <= 2) return states.join(', ');
    return `${states.slice(0, 2).join(', ')} +${states.length - 2}`;
  }

  protected setRate(band: DeliveryBand, value: string): void {
    const n = Math.floor(Number(value));
    this.ratesMessage.set(null);
    this.ratesDraft.set({ ...this.shownRates(), [band]: Number.isFinite(n) && n >= 0 ? n : 0 });
  }

  protected resetRatesToDefault(): void {
    this.ratesMessage.set(null);
    this.ratesDraft.set({ ...DELIVERY_FEES });
  }

  protected cancelRates(): void {
    this.ratesDraft.set(null);
    this.ratesMessage.set(null);
  }

  protected async saveRates(): Promise<void> {
    const me = this.me();
    const draft = this.ratesDraft();
    if (!me || !draft || !this.ratesDirty() || this.ratesSaving()) return;
    this.ratesSaving.set(true);
    const error = await this.store.saveDeliveryRates(me.id, draft);
    this.ratesSaving.set(false);
    if (error) return this.ratesMessage.set({ ok: false, text: error });
    this.ratesDraft.set(null);
    this.ratesMessage.set(null);
    this.ratesPulse.update((n) => n + 1);
  }

  /** Every state grouped by the fee a buyer there pays for an order from this farm. */
  protected readonly deliveryBands = computed(() => {
    const from = this.farmLocationText();
    const bands: Record<DeliveryBand, string[]> = { sameState: [], sameZone: [], otherZone: [] };
    for (const state of NIGERIAN_STATES_FOR_DELIVERY) {
      bands[deliveryFee(from, state).band].push(state === 'FCT' ? 'FCT (Abuja)' : state);
    }
    return (Object.keys(bands) as DeliveryBand[]).map((band) => ({
      band,
      label: DELIVERY_BAND_LABEL[band],
      fee: this.farmRates()[band],
      states: bands[band],
    }));
  });

  /** Paid orders that carried a delivery fee, newest first. */
  protected readonly deliveryOrders = computed(() =>
    this.orders().filter(
      (o) => (o.deliveryFee ?? 0) > 0 && o.status !== 'Awaiting payment' && o.status !== 'Cancelled',
    ),
  );
  protected readonly deliveryEarned = computed(() =>
    this.deliveryOrders().reduce((sum, o) => sum + (o.deliveryFee ?? 0), 0),
  );
  protected readonly deliveriesPending = computed(
    () => this.deliveryOrders().filter((o) => o.status !== 'Delivered').length,
  );

  /** The buyer's state for an order, from its delivery address. */
  protected orderState(address: string): string {
    const state = detectState(address);
    return state === 'FCT' ? 'FCT (Abuja)' : state || 'Unknown';
  }

  /** What customers have said about my produce. */
  protected readonly reviews = signal<Review[]>([]);
  protected readonly averageRating = computed(() => {
    const list = this.reviews();
    return list.length
      ? Math.round((list.reduce((sum, r) => sum + r.rating, 0) / list.length) * 10) / 10
      : 0;
  });

  /** Selected rating filter: 0 = all ratings, 1-5 = specific star rating. */
  protected readonly filterRating = signal<number>(0);
  /** Search query for review comment, author, or product name. */
  protected readonly searchQuery = signal<string>('');
  /** Active review id being replied to by the farmer. */
  protected readonly replyingTo = signal<string | null>(null);
  /** Farmer replies stored locally / by review id. */
  protected readonly replies = signal<Record<string, string>>({});
  /** Review ID recently copied to clipboard for visual feedback. */
  protected readonly copiedId = signal<string | null>(null);

  protected readonly filteredReviews = computed(() => {
    let list = this.reviews();
    const star = this.filterRating();
    if (star > 0) {
      list = list.filter((r) => r.rating === star);
    }
    const q = this.searchQuery().trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.author.toLowerCase().includes(q) ||
          r.comment.toLowerCase().includes(q) ||
          this.productName(r.productId).toLowerCase().includes(q),
      );
    }
    return list;
  });

  protected readonly satisfactionRate = computed(() => {
    const list = this.reviews();
    if (!list.length) return 100;
    const positive = list.filter((r) => r.rating >= 4).length;
    return Math.round((positive / list.length) * 100);
  });

  protected readonly Math = Math;

  protected ratingCount(star: number): number {
    return this.reviews().filter((r) => r.rating === star).length;
  }

  protected ratingPercent(star: number): number {
    const total = this.reviews().length;
    return total ? Math.round((this.ratingCount(star) / total) * 100) : 0;
  }

  protected product(id: string) {
    return (
      this.products().find((p) => p.id === id) ??
      this.store.crops().find((p) => p.id === id) ??
      this.store.animals().find((a) => a.id === id)
    );
  }

  protected productCategory(prod: Crop | { name: string }): string {
    return 'category' in prod ? (prod as Crop).category : 'Livestock';
  }

  protected productOrigin(prod: Crop | { name: string }): string {
    return 'origin' in prod ? (prod as Crop).origin : '';
  }

  protected productLink(id: string): string[] {
    if (id.startsWith('animal-')) return ['/livestock', id];
    return ['/crops', id];
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join('');
  }

  protected copyTestimonial(review: Review): void {
    const text = `"${review.comment}" by ${review.author} on ${this.productName(review.productId)} (FarmDirect ★★★★★)`;
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    this.copiedId.set(review.id);
    setTimeout(() => {
      if (this.copiedId() === review.id) {
        this.copiedId.set(null);
      }
    }, 2500);
  }

  protected toggleReply(reviewId: string): void {
    this.replyingTo.update((current) => (current === reviewId ? null : reviewId));
  }

  protected saveReply(reviewId: string, replyText: string): void {
    const cleanReply = sanitizeText(replyText, 1000);
    if (!cleanReply) return;
    this.replies.update((prev) => ({
      ...prev,
      [reviewId]: cleanReply,
    }));
    this.replyingTo.set(null);
  }

  protected readonly tabs = computed<DashTab[]>(() => [
    { id: 'overview', label: 'Overview', icon: 'grid', group: 'Workspace' },
    { id: 'analytics', label: 'Analytics', icon: 'chart', group: 'Workspace' },
    { id: 'orders', label: 'Orders', icon: 'box', group: 'Farm', count: this.toFulfil().length },
    { id: 'delivery', label: 'Delivery', icon: 'truck', group: 'Farm' },
    {
      id: 'products',
      label: 'My Produce',
      icon: 'tag',
      group: 'Farm',
      count: this.lowStockItems().length > 0 ? this.lowStockItems().length : undefined,
    },
    {
      id: 'reviews',
      label: 'Reviews',
      icon: 'star',
      group: 'Farm',
      count: this.reviews().length,
    },
    {
      id: 'verification',
      label: 'KYC & Verification',
      icon: 'shield',
      group: 'Farm',
      count: !this.isVerifiedForListing() ? 1 : undefined,
    },
    { id: 'profile', label: 'Farm Profile', icon: 'leaf', group: 'Account' },
    { id: 'settings', label: 'Settings', icon: 'settings', group: 'Account' },
  ]);

  protected readonly isVerifiedForListing = computed(() => isFarmerVerified(this.me()));
  protected readonly listingGateErrors = computed(() => getFarmerVerificationErrors(this.me()));
  protected readonly listingGateNotice = signal<string | null>(null);

  /* ---- KYC & Verification Form State ---- */
  protected readonly kycNin = signal('');
  /** Home and farmland addresses, field by field. */
  protected readonly kycHome = signal<AddressParts>({ ...EMPTY_ADDRESS });
  protected readonly kycFarm = signal<AddressParts>({ ...EMPTY_ADDRESS });
  /** "My farm is at my home address". */
  protected readonly kycFarmSame = signal(false);
  protected readonly sizeUnits = ['Hectares', 'Acres', 'Plots', 'Square metres'];
  protected readonly kycSizeValue = signal('');
  protected readonly kycSizeUnit = signal('Hectares');
  /** Bumped after a successful submission to play the green tick popup. */
  protected readonly kycPulse = signal(0);
  protected readonly kycCropProduces = signal('');
  protected readonly kycStateOfOrigin = signal('Ogun');
  protected readonly kycDocumentUrl = signal('');
  protected readonly kycSaving = signal(false);
  protected readonly kycSuccess = signal(false);
  protected readonly kycError = signal('');

  /* ---- Quick Restock State ---- */
  protected readonly restockingId = signal<string | null>(null);
  protected readonly restockQty = signal<number>(10);
  protected readonly restockSaved = signal<string | null>(null);

  protected startRestock(product: Crop): void {
    this.restockingId.set(product.id);
    this.restockQty.set(product.quantity <= 0 ? 10 : product.quantity + 10);
  }

  protected async saveRestock(product: Crop): Promise<void> {
    const qty = this.restockQty();
    if (qty < 0) return;
    await this.store.updateStock(product.id, qty);
    this.restockingId.set(null);
    this.restockSaved.set(product.id);
    setTimeout(() => {
      if (this.restockSaved() === product.id) this.restockSaved.set(null);
    }, 2500);
  }

  /* ---- Add / edit listing form ---- */
  /** null = form closed, "new" = adding, otherwise the id being edited. */
  protected readonly editing = signal<string | null>(null);
  protected readonly form = signal<ProductForm>(EMPTY_FORM);
  protected readonly formError = signal('');
  protected readonly saved = signal(false);
  /** Bumped on every successful Farm Profile save to play the animated "saved" toast. */
  protected readonly profilePulse = signal(0);

  constructor() {
    // Load reviews for my products whenever the product list changes.
    effect(() => {
      const ids = this.products().map((p) => p.id);
      if (ids.length === 0) {
        untracked(() => this.reviews.set([]));
        return;
      }
      untracked(async () => this.reviews.set(await this.store.loadReviews(ids)));
    });

    // Populate KYC form fields from farm record
    effect(() => {
      const farm = this.me();
      if (farm) {
        untracked(() => {
          if (!this.kycNin() && farm.nin) this.kycNin.set(farm.nin.replace(/\D/g, '').slice(0, 11));
          if (!this.kycHome().state && !this.kycHome().street) {
            const home = farm.addressParts?.home;
            this.kycHome.set(
              home?.state || home?.street
                ? { ...EMPTY_ADDRESS, ...home }
                : { ...EMPTY_ADDRESS, street: (farm.residentialAddress ?? '').slice(0, 115) },
            );
          }
          if (!this.kycFarm().state && !this.kycFarm().street) {
            const land = farm.addressParts?.farm;
            this.kycFarm.set(
              land?.state || land?.street
                ? { ...EMPTY_ADDRESS, ...land }
                : { ...EMPTY_ADDRESS, street: (farm.farmAddress || farm.location || '').slice(0, 115) },
            );
          }
          if (!this.kycSizeValue() && farm.farmSize) {
            // "20 Hectares" -> 20 + Hectares
            const m = farm.farmSize.match(/^\s*([\d.,]+)\s*(.*)$/);
            if (m) {
              this.kycSizeValue.set(m[1].replace(/,/g, ''));
              const unit = this.sizeUnits.find((u) => u.toLowerCase().startsWith(m[2].trim().toLowerCase().slice(0, 4)));
              if (unit && m[2].trim()) this.kycSizeUnit.set(unit);
            }
          }
          if (!this.kycCropProduces() && farm.cropProduces) {
            this.kycCropProduces.set(farm.cropProduces);
          }
          if (farm.stateOfOrigin) {
            this.kycStateOfOrigin.set(farm.stateOfOrigin);
          }
          if (!this.kycDocumentUrl() && farm.documentUrl) {
            this.kycDocumentUrl.set(farm.documentUrl);
          }
        });
      }
    });
  }

  protected async submitKyc(): Promise<void> {
    const me = this.me();
    if (!me) return;

    const nin = this.kycNin().replace(/\D/g, '').slice(0, 11);
    const home = this.kycHome();
    const land = this.kycFarmSame() ? home : this.kycFarm();
    const sizeNumber = Number(this.kycSizeValue());
    const cropProduces = sanitizeText(this.kycCropProduces(), 200);
    const stateOfOrigin = sanitizeText(this.kycStateOfOrigin(), 60);
    const documentUrl = sanitizeUrl(this.kycDocumentUrl());

    this.kycError.set('');
    this.kycSuccess.set(false);

    if (!/^\d{11}$/.test(nin)) {
      return this.kycError.set('National Identity Number (NIN) must be exactly 11 digits.');
    }
    const homeProblem = this.addressProblem(home, 'home');
    if (homeProblem) return this.kycError.set(homeProblem);
    const farmProblem = this.kycFarmSame() ? '' : this.addressProblem(land, 'farm');
    if (farmProblem) return this.kycError.set(farmProblem);
    if (!Number.isFinite(sizeNumber) || sizeNumber <= 0 || sizeNumber > 1_000_000) {
      return this.kycError.set('Enter your farm size as a number, e.g. 15.');
    }
    if (!this.sizeUnits.includes(this.kycSizeUnit())) {
      return this.kycError.set('Choose a unit for your farm size.');
    }

    const residentialAddress = formatAddress(home);
    const farmAddress = formatAddress(land);
    // Short form, shown as the origin on produce cards: "Abeokuta, Ogun State".
    const stateName = land.state === 'FCT - Abuja' ? 'FCT, Abuja' : `${land.state} State`;
    const location = sanitizeText(`${land.city}, ${stateName}`, 160);
    const unit = sizeNumber === 1 ? this.kycSizeUnit().replace(/s$/, '') : this.kycSizeUnit();
    const farmSize = `${+sizeNumber.toFixed(2)} ${unit}`;
    if (cropProduces.length < 2) {
      return this.kycError.set('Please list your primary crop produces (e.g. Tomatoes, Cassava, Yam).');
    }

    this.kycSaving.set(true);
    const error = await this.store.submitFarmerVerification(me.id, {
      nin,
      residentialAddress,
      location,
      farmSize,
      cropProduces,
      stateOfOrigin,
      documentUrl,
      farmAddress,
      addressParts: { home, farm: land },
    });
    this.kycSaving.set(false);

    if (error) {
      this.kycError.set(error);
    } else {
      this.kycSuccess.set(true);
      this.kycPulse.update((n) => n + 1);
    }
  }

  /** NIN box: digits only, at most 11. */
  protected onNinInput(input: HTMLInputElement): void {
    const digits = input.value.replace(/\D/g, '').slice(0, 11);
    if (input.value !== digits) input.value = digits;
    this.kycNin.set(digits);
  }

  /** What is missing from an address, or '' when it's complete. */
  private addressProblem(a: AddressParts, which: 'home' | 'farm'): string {
    const place = which === 'home' ? 'home address' : 'farmland address';
    if (!a.state) return `Choose the state of your ${place}.`;
    if (!a.lga || !(LGAS_BY_STATE[a.state] ?? []).includes(a.lga)) {
      return `Choose the local government area of your ${place}.`;
    }
    if (!sanitizeText(a.city, 50)) return `Enter the city or town of your ${place}.`;
    if (sanitizeText(a.street, 115).length < 5) {
      return which === 'home'
        ? 'Enter your house number and street.'
        : 'Enter the road or street where your farm is.';
    }
    return '';
  }

  protected productName(id: string): string {
    return this.products().find((p) => p.id === id)?.name ?? 'Removed listing';
  }

  protected stars(rating: number): string {
    return '★'.repeat(rating) + '☆'.repeat(5 - rating);
  }

  protected startAdd(): void {
    const me = this.me();
    if (!me || !isFarmerVerified(me)) {
      const reasons = getFarmerVerificationErrors(me);
      this.listingGateNotice.set(
        `NIN and KYC verification are compulsory to list produce on the marketplace. ${reasons.join(' ')}`,
      );
      return;
    }
    this.listingGateNotice.set(null);
    this.form.set(EMPTY_FORM);
    this.formError.set('');
    this.resetPhoto('');
    this.editing.set('new');
  }

  protected startEdit(product: Crop): void {
    this.form.set({
      name: product.name,
      category: product.category,
      price: product.price,
      unit: product.unit,
      quantity: product.quantity,
      description: product.description,
      discountPercent: product.discountPercent ?? 0,
      discountEndsOn: watDate(product.discountEndsAt),
    });
    this.formError.set('');
    this.resetPhoto(product.image ? photo(product.image, 400) : '');
    this.editing.set(product.id);
  }

  /* ---- Produce photo (shrunk in the browser, uploaded on save) ---- */
  /* ---- Farmer discount ---- */
  protected readonly maxDiscount = MAX_FARMER_DISCOUNT;
  protected readonly todayWat = todayWat;
  /** The listing's active discount right now (0 if none or ended), for badges in the list. */
  protected readonly cropDiscount = cropDiscount;
  /** Price per unit after the discount being typed, for the live preview in the form. */
  protected readonly discountedPrice = computed(() => {
    const f = this.form();
    return applyDiscount(f.price || 0, f.discountPercent ?? 0);
  });

  protected readonly maxPhotoKb = Math.round(MAX_UPLOAD_BYTES / 1024);
  /** The new, already-shrunk photo waiting to be uploaded when the form is saved. */
  private readonly photoBlob = signal<Blob | null>(null);
  /** What the form shows: the new photo's preview, or the listing's current photo. */
  protected readonly photoPreview = signal('');
  protected readonly photoBusy = signal(false);
  protected readonly photoInfo = signal('');
  protected readonly saving = signal(false);

  private resetPhoto(current: string): void {
    const old = this.photoPreview();
    if (old.startsWith('blob:')) URL.revokeObjectURL(old);
    this.photoBlob.set(null);
    this.photoPreview.set(current);
    this.photoInfo.set('');
  }

  protected async onPhotoPicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow picking the same file again
    if (!file) return;

    this.formError.set('');
    this.photoBusy.set(true);
    try {
      const blob = await compressImage(file);
      const old = this.photoPreview();
      if (old.startsWith('blob:')) URL.revokeObjectURL(old);
      this.photoBlob.set(blob);
      this.photoPreview.set(URL.createObjectURL(blob));
      this.photoInfo.set(
        `Ready: shrunk from ${Math.max(1, Math.round(file.size / 1024))} KB to ${Math.max(1, Math.round(blob.size / 1024))} KB.`,
      );
    } catch (err) {
      this.formError.set(err instanceof ImageResizeError ? err.message : 'That photo could not be used.');
    } finally {
      this.photoBusy.set(false);
    }
  }

  protected cancelEdit(): void {
    this.resetPhoto('');
    this.editing.set(null);
  }

  protected setField(field: keyof ProductForm, value: string): void {
    this.form.update((f) => ({
      ...f,
      [field]:
        field === 'price' || field === 'quantity'
          ? Math.max(0, Math.floor(Number(value)) || 0)
          : field === 'discountPercent'
            ? Math.min(MAX_FARMER_DISCOUNT, Math.max(0, Math.floor(Number(value)) || 0))
            : value,
    }));
  }

  protected async saveProduct(): Promise<void> {
    const me = this.me();
    const editing = this.editing();
    if (!me || !editing) return;

    if (!isFarmerVerified(me)) {
      const reasons = getFarmerVerificationErrors(me);
      return this.formError.set(
        `National Identity Number (NIN) and KYC verification are compulsory before you can list produce. ${reasons.join(' ')}`,
      );
    }

    const raw = this.form();
    const form: ProductForm = {
      name: sanitizeText(raw.name, 120),
      category: raw.category,
      price: sanitizeNumber(raw.price, 0),
      unit: sanitizeText(raw.unit, 30),
      quantity: sanitizeNumber(raw.quantity ?? 0, 0),
      description: sanitizeText(raw.description, 2000),
      discountPercent: raw.discountPercent ?? 0,
      discountEndsOn: raw.discountEndsOn || undefined,
    };

    if (form.name.length < 2) return this.formError.set('Give the listing a name.');
    if (form.price <= 0) return this.formError.set('Enter a price above ₦0.');
    if (form.discountPercent && form.discountEndsOn && form.discountEndsOn < todayWat()) {
      return this.formError.set('The discount end date is in the past. Pick today or a later date, or leave it empty.');
    }
    if (this.photoBusy() || this.saving()) return;

    this.saving.set(true);
    try {
      // Upload the new photo first, so the listing is saved with its URL.
      const blob = this.photoBlob();
      if (blob) {
        const upload = await this.store.uploadProductImage(me.id, blob);
        if (upload.error || !upload.url) return this.formError.set(upload.error ?? 'Photo upload failed.');
        form.image = upload.url;
      }

      const previous = this.products().find((p) => p.id === editing);
      const error =
        editing === 'new'
          ? await this.store.addProduct(me.id, form)
          : await this.store.updateProduct(editing, form, previous?.status === 'rejected');
      if (error) {
        // Don't leave an unused photo behind in storage.
        if (form.image) await this.store.deleteProductImage(form.image);
        return this.formError.set(error);
      }
      // The old photo was replaced: free its storage.
      if (form.image && previous?.image && previous.image !== form.image) {
        await this.store.deleteProductImage(previous.image);
      }
      this.cancelEdit();
    } finally {
      this.saving.set(false);
    }
  }

  protected togglePause(product: Crop): void {
    void this.store.setProductStatus(product.id, product.status === 'live' ? 'paused' : 'live');
  }

  protected remove(product: Crop): void {
    if (confirm(`Delete "${product.name}"? This cannot be undone.`)) {
      void this.store.deleteProduct(product.id);
    }
  }

  protected async saveProfile(name: string, location: string): Promise<void> {
    const me = this.me();
    this.saved.set(false);
    const cleanName = sanitizeText(name, 120);
    const cleanLocation = sanitizeText(location, 160);
    if (!me || cleanName.length < 2) return;
    const error = await this.store.updateFarm(me.id, cleanName, cleanLocation);
    this.saved.set(!error);
    if (!error) this.profilePulse.update((n) => n + 1);
  }
}

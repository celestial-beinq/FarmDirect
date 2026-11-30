import { Injectable, afterNextRender, computed, effect, signal } from '@angular/core';

export interface CartItem {
  /** Unique per product + pack size, so the same choice merges into one line. */
  key: string;
  productId: string;
  kind: 'crop' | 'animal' | 'pool';
  /** crop: the pack size label, e.g. "5kg" */
  option?: string;
  /** pool: the pool being joined. Missing on a pool line means "start a new pool". */
  poolId?: string;
  title: string;
  detail: string;
  image: string;
  /**
   * Shown in the basket only. The amount actually charged is recalculated
   * on the server at checkout (pool shares send `unitPrice` as the
   * contribution, which the server validates against the pool).
   */
  unitPrice: number;
  /** Price per pack before the farmer's discount, when one applied at the time. */
  originalUnitPrice?: number;
  /** The farmer's discount percentage when the item was added (display only). */
  discountPercent?: number;
  qty: number;
  /** Whole animals and pool shares are one-off — no quantity stepper. */
  fixedQty?: boolean;
  link: string;
}

const STORAGE_KEY = 'farmdirect.cart.v2';

/** The basket. Kept in this browser until checkout; nothing sensitive is stored. */
@Injectable({ providedIn: 'root' })
export class CartService {
  readonly items = signal<CartItem[]>([]);
  readonly count = computed(() => this.items().reduce((n, i) => n + i.qty, 0));
  readonly total = computed(() => this.items().reduce((n, i) => n + i.qty * i.unitPrice, 0));
  readonly originalTotal = computed(() =>
    this.items().reduce((n, i) => n + i.qty * (i.originalUnitPrice ?? i.unitPrice), 0),
  );
  readonly savings = computed(() => Math.max(0, this.originalTotal() - this.total()));

  /** Short confirmation shown by the app shell after something is added. */
  readonly notice = signal<string | null>(null);

  private loaded = false;
  private noticeTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // localStorage only exists in the browser, so load after the first render
    // (this also keeps server-rendered HTML and the first client render in sync).
    afterNextRender(() => {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) this.items.set(JSON.parse(saved));
      } catch {
        // Unreadable or blocked storage: start with an empty basket.
      }
      this.loaded = true;
    });

    effect(() => {
      const items = this.items();
      if (!this.loaded) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      } catch {
        // Storage full or blocked: the basket still works for this visit.
      }
    });
  }

  add(item: CartItem): void {
    this.items.update((items) => {
      const existing = items.find((i) => i.key === item.key);
      if (!existing) return [...items, item];
      return items.map((i) =>
        i.key !== item.key
          ? i
          : item.fixedQty
            ? item
            : {
                ...i,
                unitPrice: item.unitPrice,
                originalUnitPrice: item.originalUnitPrice,
                discountPercent: item.discountPercent,
                qty: i.qty + item.qty,
              },
      );
    });
    this.notice.set(`${item.title} added to your basket`);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), 3500);
  }

  setQty(key: string, qty: number): void {
    if (qty < 1) return this.remove(key);
    this.items.update((items) =>
      items.map((i) => (i.key === key ? { ...i, qty: Math.min(99, qty) } : i)),
    );
  }

  remove(key: string): void {
    this.items.update((items) => items.filter((i) => i.key !== key));
  }

  clear(): void {
    this.items.set([]);
  }
}

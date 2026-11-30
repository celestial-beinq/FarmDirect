import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  DELIVERY_BAND_LABEL,
  type DeliveryBand,
  buyerLocation,
  DELIVERY_FEES,
  deliveryFee,
  needsDelivery,
} from '../../../../supabase/functions/_shared/pricing';
import { AuthService } from '../../core/auth.service';
import { CartItem, CartService } from '../../core/cart.service';
import { buyOptions } from '../../core/data';
import { StoreService } from '../../core/store.service';
import { Icon } from '../../shared/icon';
import { NairaPipe, PhotoPipe } from '../../shared/pipes';

/** One basket line, priced from the current listing (not the price saved when it was added). */
interface PricedLine {
  unitPrice: number;
  originalUnitPrice: number;
  discountPercent: number;
  /** False when the listing is gone, paused, or no longer sold in this pack size. */
  available: boolean;
}

interface FarmDelivery {
  farmId: string;
  farmName: string;
  fee: number;
  band: DeliveryBand;
}

@Component({
  selector: 'app-basket',
  imports: [RouterLink, Icon, NairaPipe, PhotoPipe],
  templateUrl: './basket.html',
  styleUrl: './basket.css',
})
export class Basket {
  protected readonly cart = inject(CartService);
  private readonly auth = inject(AuthService);
  protected readonly store = inject(StoreService);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  /** True when the problem is a missing delivery address, to show a link to fix it. */
  protected readonly needsAddress = signal(false);
  protected readonly bandLabel = DELIVERY_BAND_LABEL;

  /**
   * The exact amount the buyer will be charged, worked out with the same
   * pricing code the checkout function uses (supabase/functions/_shared/pricing.ts):
   * current prices, the farmer's discount, and one delivery fee per farm.
   * The total is sent to checkout, which refuses to charge anything different.
   */
  protected readonly quote = computed(() => {
    const crops = new Map(this.store.crops().map((c) => [c.id, c]));
    const animals = new Map(this.store.animals().map((a) => [a.id, a]));
    const farmers = new Map(this.store.farmers().map((f) => [f.id, f]));
    const profile = this.auth.profile();
    const buyerAt = buyerLocation(profile?.addressParts?.state, profile?.address);

    const lines = new Map<string, PricedLine>();
    const farmKinds = new Map<string, CartItem['kind'][]>();
    let itemsTotal = 0;
    let originalTotal = 0;

    for (const item of this.cart.items()) {
      let line: PricedLine = { unitPrice: item.unitPrice, originalUnitPrice: item.unitPrice, discountPercent: 0, available: false };
      let farmId = '';

      if (item.kind === 'crop') {
        const crop = crops.get(item.productId);
        const option = crop && crop.status === 'live' ? buyOptions(crop).find((o) => o.label === item.option) : undefined;
        if (crop && option) {
          line = { unitPrice: option.price, originalUnitPrice: option.originalPrice, discountPercent: option.discountPercent, available: true };
          farmId = crop.farmerId;
        }
      } else {
        const animal = animals.get(item.productId);
        if (animal) {
          // Whole animal: today's price. Pool share: the amount the buyer chose.
          const price = item.kind === 'animal' ? animal.price : item.unitPrice;
          line = { unitPrice: price, originalUnitPrice: price, discountPercent: 0, available: true };
          farmId = animal.farmerId;
        }
      }

      lines.set(item.key, line);
      if (!line.available) continue;
      itemsTotal += line.unitPrice * item.qty;
      originalTotal += line.originalUnitPrice * item.qty;
      farmKinds.set(farmId, [...(farmKinds.get(farmId) ?? []), item.kind]);
    }

    const deliveries: FarmDelivery[] = [];
    for (const [farmId, kinds] of farmKinds) {
      if (!needsDelivery(kinds)) continue;
      const farmer = farmers.get(farmId);
      // Same inputs as checkout: the farm's public location and its own prices.
      const { fee, band } = deliveryFee(farmer?.location, buyerAt, farmer?.deliveryRates ?? DELIVERY_FEES);
      deliveries.push({ farmId, farmName: farmer?.name ?? 'Farm', fee, band });
    }
    const deliveryTotal = deliveries.reduce((sum, d) => sum + d.fee, 0);

    return {
      lines,
      itemsTotal,
      originalTotal,
      savings: Math.max(0, originalTotal - itemsTotal),
      deliveries,
      deliveryTotal,
      total: itemsTotal + deliveryTotal,
      unavailable: this.cart.items().filter((i) => !lines.get(i.key)?.available),
    };
  });

  protected line(key: string): PricedLine | undefined {
    return this.quote().lines.get(key);
  }

  /** Sends the basket to the server and goes to Paystack to pay exactly `quote().total`. */
  protected async pay(): Promise<void> {
    this.problem.set('');
    this.needsAddress.set(false);
    await this.auth.ready;
    const profile = this.auth.profile();

    if (!profile) {
      await this.router.navigate(['/login'], { queryParams: { next: 'basket' } });
      return;
    }
    if (profile.role !== 'customer') {
      return this.problem.set(
        'Only customer accounts can place orders. Sign in as a customer to continue.',
      );
    }
    if (!profile.address.trim()) {
      this.needsAddress.set(true);
      return this.problem.set('Add a delivery address before paying.');
    }
    const unavailable = this.quote().unavailable;
    if (unavailable.length) {
      return this.problem.set(
        `Please remove ${unavailable.map((i) => `"${i.title}"`).join(', ')}: no longer available.`,
      );
    }

    this.busy.set(true);
    const { data, error } = await this.store.checkout(this.cart.items(), this.quote().total);
    if (error || !data) {
      this.busy.set(false);
      // Prices may have changed since the page loaded: reload them so the
      // basket shows the new total before the buyer tries again.
      if (/changed/i.test(error ?? '')) await this.store.refresh();
      return this.problem.set(error ?? 'Could not start the payment. Please try again.');
    }
    // Paystack's own secure payment page. Card details never touch our site.
    location.href = data.authorizationUrl;
  }
}

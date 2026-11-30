import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DELIVERY_FEES,
  buyOptions as serverOptions,
  deliveryFee,
  deliveryRates,
  detectState,
} from '../../supabase/functions/_shared/pricing';
import { App } from './app';
import { tone } from './core/accounts';
import { CartItem, CartService } from './core/cart.service';
import { buyOptions, defaultCropImage, formatUnit, photo, resolveCropImage } from './core/data';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the brand name', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.logo')?.textContent).toContain('FarmDirect');
  });

  it('should total the basket and merge repeated items', () => {
    const cart = TestBed.inject(CartService);
    const item: CartItem = {
      key: 'a',
      productId: 'p1',
      kind: 'crop',
      option: '5kg',
      title: 'A',
      detail: '5kg',
      image: '',
      unitPrice: 500,
      qty: 1,
      link: '/',
    };
    cart.add(item);
    cart.add({ ...item, qty: 2 });
    expect(cart.items().length).toBe(1);
    expect(cart.count()).toBe(3);
    expect(cart.total()).toBe(1500);

    cart.add({
      key: 'b',
      productId: 'p2',
      kind: 'crop',
      option: '10 dericas',
      title: 'Beans',
      detail: '10 dericas',
      image: '',
      unitPrice: 10900,
      originalUnitPrice: 11010,
      discountPercent: 1,
      qty: 1,
      link: '/crops/p2',
    });
    expect(cart.originalTotal()).toBe(12510);
    expect(cart.total()).toBe(12400);
    expect(cart.savings()).toBe(110);
  });

  it('should charge exactly units × price, with no automatic bulk discount', () => {
    // The site and the server share one pricing file; this guards against drift.
    expect(buyOptions({ price: 1200, unit: 'kg' })).toEqual(serverOptions(1200, 'kg'));
    expect(buyOptions({ price: 1200, unit: 'kg' }).map((o) => o.price)).toEqual([
      6000, 12000, 30000, 18000, 54000,
    ]);
    expect(
      buyOptions({ price: 1101, unit: 'derica' }).map((o) => [o.label, o.price, o.originalPrice, o.discountPercent]),
    ).toEqual([
      ['1 derica', 1101, 1101, 0],
      ['5 dericas', 5505, 5505, 0],
      ['10 dericas', 11010, 11010, 0],
    ]);
  });

  it('should apply only the farmer discount, and only until it ends', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(buyOptions({ price: 1000, unit: 'bag', discountPercent: 10 }).map((o) => o.price)).toEqual([900, 4500, 9000]);
    expect(buyOptions({ price: 1000, unit: 'bag', discountPercent: 10, discountEndsAt: future })[0].price).toBe(900);
    expect(buyOptions({ price: 1000, unit: 'bag', discountPercent: 10, discountEndsAt: past })[0].price).toBe(1000);
    // Over the 50% cap is ignored rather than trusted.
    expect(buyOptions({ price: 1000, unit: 'bag', discountPercent: 90 })[0].price).toBe(1000);
    // Website and server agree on discounted prices too.
    expect(buyOptions({ price: 1101, unit: 'derica', discountPercent: 15 })).toEqual(serverOptions(1101, 'derica', 15));
  });

  it('should charge delivery by distance zone, and the top band when unsure', () => {
    expect(detectState('Abeokuta, Ogun State')).toBe('Ogun');
    expect(detectState('12 Lagos Street, Ikeja, Lagos')).toBe('Lagos');
    expect(detectState('sjsbjsb, dhhd, Isoko South LGA, Delta State, gugu, Etim Ekpo LGA, Akwa Ibom State')).toBe('Akwa Ibom');
    expect(detectState('Garki, Abuja')).toBe('FCT');
    expect(detectState('Nigeria')).toBe('');
    expect(deliveryFee('Abeokuta, Ogun State', 'Ogun').fee).toBe(DELIVERY_FEES.sameState);
    expect(deliveryFee('Abeokuta, Ogun State', 'Ikeja, Lagos').fee).toBe(DELIVERY_FEES.sameZone);
    expect(deliveryFee('Kano, Kano State', 'Lagos').fee).toBe(DELIVERY_FEES.otherZone);
    expect(deliveryFee('Lagos', '').fee).toBe(DELIVERY_FEES.otherZone);
    // A farm's own prices replace the defaults; invalid values fall back to them.
    const own = deliveryRates({ same_state: 0, same_zone: 2500, other_zone: 999999 });
    expect(own).toEqual({ sameState: 0, sameZone: 2500, otherZone: DELIVERY_FEES.otherZone });
    expect(deliveryFee('Lagos', 'Lagos', own).fee).toBe(0);
    expect(deliveryFee('Lagos', 'Ibadan, Oyo', own).fee).toBe(2500);
  });

  it('should build photo URLs, unit labels, and status colours', () => {
    expect(photo('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(photo('123-abc', 400)).toContain('photo-123-abc?w=400');
    expect(formatUnit('bunch', 1)).toBe('bunch');
    expect(formatUnit('bunch', 5)).toBe('bunches');
    expect(formatUnit('kg', 10)).toBe('kg');
    expect(formatUnit('box', 3)).toBe('boxes');
    expect(tone('Delivered')).toBe('good');
    expect(tone('Awaiting payment')).toBe('warn');
    expect(tone('Cancelled')).toBe('bad');
  });

  it('should match beans and other named crops to real crop images instead of the rice fallback', () => {
    expect(defaultCropImage('Grains', 'Beans')).toBe('/images/beans.jpg');
    expect(defaultCropImage('Grains', 'Honey Beans')).toBe('/images/beans.jpg');
    expect(defaultCropImage('Grains', 'White Cowpea')).toBe('/images/cowpea.jpg');
    expect(defaultCropImage('Grains', 'Abakaliki Rice')).toBe('/images/rice.jpg');

    expect(resolveCropImage('/images/rice.jpg', 'Grains', 'Beans')).toBe('/images/beans.jpg');
    expect(resolveCropImage('/images/rice.jpg', 'Grains', 'Abakaliki Rice')).toBe('/images/rice.jpg');
    expect(resolveCropImage('https://example.com/custom-beans.jpg', 'Grains', 'Beans')).toBe(
      'https://example.com/custom-beans.jpg',
    );
  });
});

import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { buyOptions as serverOptions } from '../../supabase/functions/_shared/pricing';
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

  it('should show the same prices the checkout function charges with max 1% discount', () => {
    // The site and the server share one pricing file; this guards against drift.
    expect(buyOptions({ price: 1200, unit: 'kg' })).toEqual(serverOptions(1200, 'kg'));
    expect(buyOptions({ price: 1200, unit: 'kg' }).map((o) => o.price)).toEqual([
      6000, 12000, 30000, 17910, 53460,
    ]);
    expect(buyOptions({ price: 400, unit: 'bunch' }).map((o) => [o.label, o.price, o.originalPrice, o.discountPercent])).toEqual([
      ['1 bunch', 400, 400, 0],
      ['5 bunches', 1990, 2000, 0.5],
      ['10 bunches', 3960, 4000, 1],
    ]);
    expect(
      buyOptions({ price: 1101, unit: 'derica' }).map((o) => [o.label, o.price, o.originalPrice, o.discountPercent]),
    ).toEqual([
      ['1 derica', 1101, 1101, 0],
      ['5 dericas', 5478, 5505, 0.5],
      ['10 dericas', 10900, 11010, 1],
    ]);

    for (const unitPrice of [5, 50, 100, 400, 1101, 1200]) {
      for (const option of buyOptions({ price: unitPrice, unit: 'derica' })) {
        expect(option.discountPercent).toBeLessThanOrEqual(1);
        expect((option.originalPrice - option.price) / option.originalPrice).toBeLessThanOrEqual(0.01);
        if (option.discountPercent === 0) {
          expect(option.price).toBe(option.originalPrice);
        }
      }
    }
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

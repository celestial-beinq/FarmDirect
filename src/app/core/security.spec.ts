import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Farmer, isFarmerVerified } from './accounts';
import { AuthService } from './auth.service';
import { Crop } from './data';
import { NOTIFY_TOPICS } from './settings.service';
import { StoreService } from './store.service';
import { Supabase } from './supabase';

describe('Security hardening invariants', () => {
  it('shows live crops for verified farms even when KYC/PII fields are stripped for shoppers', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: true, client: null },
        },
      ],
    });

    const store = TestBed.inject(StoreService);

    const publicVerifiedFarm: Farmer = {
      id: 'farm-verified-public',
      ownerId: null,
      name: 'Ogun Valley Farm',
      location: 'Abeokuta, Ogun State',
      status: 'verified',
      joined: '2026-11-15T00:00:00Z',
    };
    const pendingFarm: Farmer = {
      id: 'farm-pending-public',
      ownerId: null,
      name: 'Unvetted Farm',
      location: 'Ibadan, Oyo State',
      status: 'pending',
      joined: '2026-11-15T00:00:00Z',
    };

    const crops: Crop[] = [
      {
        id: 'crop-live-verified',
        name: 'Ofada Rice',
        category: 'Grains',
        price: 2600,
        unit: 'kg',
        tags: [],
        image: '/images/ofada.jpg',
        gallery: ['/images/ofada.jpg'],
        origin: 'Abeokuta, Ogun State',
        description: 'Stone-free Ofada rice.',
        highlights: [],
        farmerId: publicVerifiedFarm.id,
        quantity: 20,
        status: 'live',
      },
      {
        id: 'crop-live-unverified',
        name: 'Unvetted Maize',
        category: 'Grains',
        price: 600,
        unit: 'piece',
        tags: [],
        image: '/images/maize.jpg',
        gallery: ['/images/maize.jpg'],
        origin: 'Ibadan, Oyo State',
        description: 'Should stay hidden.',
        highlights: [],
        farmerId: pendingFarm.id,
        quantity: 20,
        status: 'live',
      },
      {
        id: 'crop-pending-verified',
        name: 'Pending Yam',
        category: 'Tubers',
        price: 2800,
        unit: 'tuber',
        tags: [],
        image: '/images/yam.jpg',
        gallery: ['/images/yam.jpg'],
        origin: 'Abeokuta, Ogun State',
        description: 'Should stay hidden.',
        highlights: [],
        farmerId: publicVerifiedFarm.id,
        quantity: 20,
        status: 'pending',
      },
    ];

    store.farmers.set([publicVerifiedFarm, pendingFarm]);
    store.crops.set(crops);

    // Public farm records must not contain KYC/PII, yet liveCrops still renders verified produce.
    expect(isFarmerVerified(publicVerifiedFarm)).toBe(false);
    expect(store.liveCrops().map((c) => c.id)).toEqual(['crop-live-verified']);
  });

  it('tracks unread notifications and admin new-sales preference', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: false, client: null },
        },
      ],
    });

    const store = TestBed.inject(StoreService);
    store.notifications.set([
      {
        id: 'n1',
        kind: 'new_sale',
        title: 'New sale: ₦12,000',
        body: 'Order FD-1001 paid.',
        link: '/admin?tab=orders',
        readAt: null,
        createdAt: '2026-11-28T15:00:00Z',
      },
      {
        id: 'n2',
        kind: 'new_order',
        title: 'New order FD-1002',
        body: 'Plum tomatoes ×2',
        link: '/farmer?tab=orders',
        readAt: '2026-11-28T15:05:00Z',
        createdAt: '2026-11-28T14:50:00Z',
      },
    ]);

    expect(store.unreadNotifications().map((n) => n.id)).toEqual(['n1']);
    await store.markNotificationRead('n1');
    expect(store.unreadNotifications()).toEqual([]);

    expect(NOTIFY_TOPICS.admin.some((t) => t.id === 'newSales' && t.on)).toBe(true);
    expect(NOTIFY_TOPICS.farmer.some((t) => t.id === 'newOrders' && t.on)).toBe(true);
  });

  it('deducts base pack units (not pack count) on checkout in demo mode', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: false, client: null },
        },
      ],
    });

    const store = TestBed.inject(StoreService);
    store.crops.set([
      {
        id: 'crop-ugu',
        name: 'Fresh Ugu Leaves',
        category: 'Vegetables',
        price: 600,
        unit: 'bunch',
        tags: [],
        image: '/images/ugu.jpg',
        gallery: ['/images/ugu.jpg'],
        origin: 'Benin City, Edo State',
        description: 'Fresh cut.',
        highlights: [],
        farmerId: 'f-edo',
        quantity: 20,
        status: 'live',
      },
    ]);

    await store.checkout([
      {
        key: 'crop:crop-ugu:5 bunches',
        productId: 'crop-ugu',
        kind: 'crop',
        option: '5 bunches',
        title: 'Fresh Ugu Leaves',
        detail: '5 bunches',
        image: '/images/ugu.jpg',
        unitPrice: 2850,
        qty: 1,
        link: '/crops/crop-ugu',
      },
    ]);

    expect(store.crops()[0].quantity).toBe(15);
  });

  it('ref-counts StoreService.watch() across multiple storefront views', () => {
    let removeCalls = 0;
    const channelObj = {
      on: () => channelObj,
      subscribe: (cb: (status: string) => void) => {
        cb('SUBSCRIBED');
        return channelObj;
      },
    };
    const fakeClient = {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      channel: () => channelObj,
      removeChannel: () => {
        removeCalls += 1;
        return Promise.resolve('ok');
      },
      rpc: () => Promise.resolve({ data: [], error: null }),
      from: () => ({
        select: () => ({
          order: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: true, client: fakeClient },
        },
      ],
    });

    const store = TestBed.inject(StoreService);
    const stopA = store.watch();
    const stopB = store.watch();
    expect(store.live()).toBe(true);

    stopA();
    stopA(); // idempotent repeat cleanup
    expect(store.live()).toBe(true);
    expect(removeCalls).toBe(0);

    stopB();
    expect(store.live()).toBe(false);
    expect(removeCalls).toBe(1);
  });

  it('reconciles pending payments on login by calling verify-payment and refreshing', async () => {
    const invoked: Array<{ name: string; body: unknown }> = [];
    const emptyOrderQuery = () => ({
      order: () => Promise.resolve({ data: [], error: null }),
    });
    const fakeClient = {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      rpc: () => Promise.resolve({ data: [], error: null }),
      functions: {
        invoke: (name: string, opts: { body: unknown }) => {
          invoked.push({ name, body: opts.body });
          return Promise.resolve({ data: { status: 'success' }, error: null });
        },
      },
      from: (table: string) => {
        if (table === 'payments') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: () =>
                      Promise.resolve({
                        data: [{ reference: 'fd_0123456789abcdef0123456789abcdef' }],
                        error: null,
                      }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            ...emptyOrderQuery(),
            limit: () => Promise.resolve({ data: [], error: null }),
          }),
        };
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: true, client: fakeClient },
        },
      ],
    });

    const auth = TestBed.inject(AuthService);
    auth.profile.set({
      id: 'cust-1',
      role: 'customer',
      name: 'Ada Obi',
      email: 'ada@example.com',
      phone: '08031234567',
      address: 'Lekki, Lagos',
      status: 'active',
      joined: '2026-11-28T00:00:00Z',
    });

    const store = TestBed.inject(StoreService);
    const confirmed = await store.reconcilePendingPayments();

    expect(confirmed).toBe(1);
    expect(invoked).toEqual([
      {
        name: 'verify-payment',
        body: { reference: 'fd_0123456789abcdef0123456789abcdef' },
      },
    ]);
  });

  it('never queries private farms or farm_kyc for shoppers and selects anon-safe review columns', async () => {
    const queriedTables: string[] = [];
    const reviewSelects: string[] = [];
    const emptyOrderQuery = () => ({
      order: () => Promise.resolve({ data: [], error: null }),
    });
    const fakeClient = {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      rpc: () => Promise.resolve({ data: [], error: null }),
      from: (table: string) => {
        queriedTables.push(table);
        if (table === 'reviews') {
          return {
            select: (cols: string) => {
              reviewSelects.push(cols);
              return {
                order: () => ({
                  in: () => ({
                    limit: () => Promise.resolve({ data: [], error: null }),
                  }),
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
              };
            },
          };
        }
        return {
          select: () => emptyOrderQuery(),
        };
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: true, client: fakeClient },
        },
      ],
    });

    const store = TestBed.inject(StoreService);
    await store.refresh();
    await store.loadReviews(['prod-1']);

    expect(queriedTables).not.toContain('farms');
    expect(queriedTables).not.toContain('farm_kyc');
    expect(reviewSelects).toEqual(['id, product_id, author_name, rating, comment, created_at']);
  });

  it('does not write farm_kyc notes when verifying an incomplete farm dossier', async () => {
    const kycWrites: unknown[] = [];
    const fakeClient = {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      rpc: () => Promise.resolve({ data: [], error: null }),
      from: (table: string) => {
        if (table === 'farm_kyc') {
          return {
            upsert: (row: unknown) => {
              kycWrites.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return {
          select: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
          update: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        };
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: Supabase,
          useValue: { configured: true, client: fakeClient },
        },
      ],
    });

    const store = TestBed.inject(StoreService);
    store.farmers.set([
      {
        id: 'farm-incomplete',
        ownerId: 'owner-1',
        name: 'Incomplete Farm',
        location: 'Jos, Plateau State',
        status: 'pending',
        joined: '2026-11-28T00:00:00Z',
        nin: '123',
      },
    ]);

    const err = await store.setFarmerStatus('farm-incomplete', 'verified', 'Approved');
    expect(err).toContain('Cannot verify farm');
    expect(kycWrites).toEqual([]);
  });
});

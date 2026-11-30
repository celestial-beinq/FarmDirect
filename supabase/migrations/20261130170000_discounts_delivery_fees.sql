-- =====================================================================
-- Farmer discounts + delivery fees
--
-- products.discount_percent / discount_ends_at
--   Set by the farmer from the listing form: 1–50% off every pack size,
--   optionally until a date. 0 = no discount. The automatic bulk discount
--   that used to exist is gone; prices are exactly units × price, minus the
--   farmer's discount (see supabase/functions/_shared/pricing.ts).
--
-- orders.delivery_fee
--   The delivery fee charged for this farm order (by distance zone).
--   orders.total INCLUDES it, so the order totals of a payment always add up
--   to exactly what Paystack debited (payments.amount).
-- =====================================================================

alter table public.products
  add column if not exists discount_percent integer not null default 0,
  add column if not exists discount_ends_at timestamptz;

alter table public.products drop constraint if exists products_discount_range;
alter table public.products add constraint products_discount_range
  check (discount_percent between 0 and 50);

alter table public.orders
  add column if not exists delivery_fee integer not null default 0;

alter table public.orders drop constraint if exists orders_delivery_fee_range;
alter table public.orders add constraint orders_delivery_fee_range
  check (delivery_fee between 0 and 100000 and delivery_fee < total);

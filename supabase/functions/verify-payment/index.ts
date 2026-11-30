/**
 * POST /functions/v1/verify-payment   { reference }
 *
 * Called when the customer returns from Paystack. Asks Paystack (using the
 * secret key) whether the payment really succeeded — the browser's word is
 * never taken for it — and if so releases the orders.
 */
import { processEmailOutbox } from '../_shared/event-emails.ts';
import { notifyPaidPurchase } from '../_shared/notifications.ts';
import {
  HttpError,
  adminClient,
  clientIp,
  json,
  optionalUser,
  paystackSecret,
  rateLimit,
  serve,
} from '../_shared/server.ts';

serve(async (req) => {
  const admin = adminClient();
  const user = await optionalUser(req, admin);
  await rateLimit(admin, user ? `verify:${user.id}` : `verify:ip:${clientIp(req)}`, 20, 60);

  const body = await req.json().catch(() => null);
  const reference = typeof body?.reference === 'string' ? body.reference : '';
  if (!/^fd_[0-9a-f]{32}$/.test(reference)) throw new HttpError(400, 'Unknown payment reference.');

  const { data: payment } = await admin
    .from('payments')
    .select('id, customer_id, status')
    .eq('reference', reference)
    .maybeSingle();
  // Same answer whether it does not exist or belongs to someone else.
  if (!payment || (user && payment.customer_id !== user.id))
    throw new HttpError(404, 'Unknown payment reference.');
  if (payment.status === 'success') {
    await notifyPaidPurchase(admin, reference);
    return json(req, 200, { status: 'success' });
  }

  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${paystackSecret()}` } },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.status) {
    console.error('Paystack verify failed', response.status, result?.message);
    throw new HttpError(502, 'We could not confirm your payment yet. Please try again shortly.');
  }

  if (result.data?.status !== 'success') {
    // "abandoned", "failed", "ongoing"... — nothing has been paid.
    return json(req, 200, { status: result.data?.status === 'failed' ? 'failed' : 'pending' });
  }
  if (
    result.data?.currency !== 'NGN' ||
    !Number.isSafeInteger(result.data?.amount) ||
    result.data.amount <= 0
  ) {
    throw new HttpError(409, 'Payment currency or amount could not be verified. Please contact support.');
  }

  const { data: outcome, error } = await admin.rpc('confirm_payment', {
    p_reference: reference,
    p_amount_kobo: result.data.amount,
  });
  if (error) throw new Error(`confirm_payment failed: ${error.message}`);
  if (outcome === 'amount_mismatch') {
    throw new HttpError(409, 'The amount paid does not match this order. Please contact support.');
  }
  if (outcome === 'confirmed' || outcome === 'already_confirmed') {
    await notifyPaidPurchase(admin, reference);
    // The sale may have pushed stock low or sold it out: send those alerts too.
    await processEmailOutbox(admin);
  }

  return json(req, 200, { status: 'success' });
});

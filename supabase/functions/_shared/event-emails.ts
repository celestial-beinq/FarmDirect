/**
 * Sends the event emails queued in public.email_outbox by database triggers
 * (see supabase/migrations/20261130150000_event_emails.sql):
 *
 *   order_delivered → farmer   (topic "deliveries")
 *   low_stock       → farmer   (topic "lowStock")
 *   new_product     → buyers   (topic "offers")
 *
 * new_review and out_of_stock are still queued but currently turned off
 * (see ENABLED_KINDS below).
 *
 * Each job ends as 'sent', 'skipped' (nobody to email, with the reason) or
 * 'failed' (retried automatically, up to 5 attempts within 3 days).
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  type EmailPayload,
  type ProfileRow,
  type SendResult,
  EMAIL_PATTERN,
  appUrl,
  escapeHtml,
  fetchProfiles,
  formatNaira,
  renderEmailShell,
  resolveUserEmail,
  sendEmail,
  wantsNotification,
} from './notifications.ts';

interface OutboxJob {
  id: string;
  kind: 'order_delivered' | 'new_review' | 'low_stock' | 'out_of_stock' | 'new_product';
  ref_id: string;
  data: { quantity?: number; threshold?: number } | null;
  attempts: number;
}

interface Outcome {
  status: 'sent' | 'failed' | 'skipped';
  error?: string;
  recipients?: number;
}

interface FarmOwner {
  farmName: string;
  ownerId: string;
  profile?: ProfileRow;
  email: string;
}

const skipped = (error: string): Outcome => ({ status: 'skipped', error });

function fromSend(result: SendResult, recipients = 1): Outcome {
  return result.ok ? { status: 'sent', recipients } : { status: 'failed', error: result.error };
}

function infoBox(rows: Array<[string, string]>): string {
  return `<div style="background:#f8faf6;border:1px solid #e2e8e0;border-radius:8px;padding:14px;margin-bottom:16px;font-size:13px;line-height:1.6;">
    ${rows.map(([k, v]) => `<div><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</div>`).join('')}
  </div>`;
}

function productPath(product: { id: string; kind?: string }): string {
  return product.kind === 'animal' ? `/livestock/${product.id}` : `/crops/${product.id}`;
}

/** Finds the farm's owner and their email, or explains why there is nobody to email. */
async function loadFarmOwner(
  admin: SupabaseClient,
  farmId: string,
  topic: string,
): Promise<FarmOwner | Outcome> {
  const { data: farm, error } = await admin
    .from('farms')
    .select('id, name, owner_id')
    .eq('id', farmId)
    .maybeSingle();
  if (error) return { status: 'failed', error: `Could not load farm: ${error.message}` };
  if (!farm) return skipped('Farm no longer exists.');
  if (!farm.owner_id) return skipped(`Farm "${farm.name}" has no owner account (sample/seed farm).`);

  const [profile] = await fetchProfiles(admin, { ids: [farm.owner_id] });
  if (profile && profile.status !== 'active') return skipped('Farmer account is suspended.');
  if (!wantsNotification(profile, topic, true)) return skipped(`Farmer turned off "${topic}" notifications.`);

  const email = await resolveUserEmail(admin, farm.owner_id, profile?.email);
  if (!EMAIL_PATTERN.test(email)) return skipped(`No email found for farm owner ${farm.owner_id}.`);
  return { farmName: farm.name, ownerId: farm.owner_id, profile, email };
}

function isOutcome(value: FarmOwner | Outcome): value is Outcome {
  return 'status' in value;
}

async function sendToFarmer(owner: FarmOwner, build: (name: string) => Omit<EmailPayload, 'to'>): Promise<Outcome> {
  const name = owner.profile?.full_name || owner.farmName;
  return fromSend(await sendEmail({ to: [{ email: owner.email, name }], ...build(name) }));
}

/* ------------------------------ Job handlers ------------------------------ */

async function orderDelivered(admin: SupabaseClient, job: OutboxJob): Promise<Outcome> {
  const { data: order, error } = await admin
    .from('orders')
    .select('id, code, farm_id, customer_name, total, address, status, order_items(title, detail, unit_price, qty)')
    .eq('id', job.ref_id)
    .maybeSingle();
  if (error) return { status: 'failed', error: `Could not load order: ${error.message}` };
  if (!order) return skipped('Order no longer exists.');

  const owner = await loadFarmOwner(admin, order.farm_id, 'deliveries');
  if (isOutcome(owner)) return owner;

  const items = (order.order_items ?? []) as Array<{ title: string; detail: string; unit_price: number; qty: number }>;
  const itemList = items
    .map((i) => `<li>${escapeHtml(i.title)}${i.detail ? ` (${escapeHtml(i.detail)})` : ''} ×${i.qty}</li>`)
    .join('');

  return sendToFarmer(owner, (name) => ({
    subject: `Order ${order.code} was delivered · FarmDirect`,
    html: renderEmailShell(
      `Order ${order.code} has been delivered`,
      `Good news, ${name}! ${order.customer_name || 'Your customer'} has received their order from ${owner.farmName}.`,
      infoBox([
        ['Order', order.code],
        ['Customer', order.customer_name || 'Customer'],
        ['Order total', formatNaira(order.total)],
      ]) + (itemList ? `<ul style="margin:0;padding-left:18px;font-size:13px;color:#334155;">${itemList}</ul>` : ''),
      { label: 'View your orders', url: appUrl('/farmer?tab=orders') },
    ),
    text: [
      `Hello ${name},`,
      '',
      `Order ${order.code} from ${owner.farmName} has been delivered to ${order.customer_name || 'your customer'}.`,
      `Order total: ${formatNaira(order.total)}`,
      ...items.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ''} x${i.qty}`),
    ].join('\n'),
  }));
}

async function newReview(admin: SupabaseClient, job: OutboxJob): Promise<Outcome> {
  const { data: review, error } = await admin
    .from('reviews')
    .select('id, rating, comment, author_name, product_id')
    .eq('id', job.ref_id)
    .maybeSingle();
  if (error) return { status: 'failed', error: `Could not load review: ${error.message}` };
  if (!review) return skipped('Review was deleted before it could be emailed.');

  const { data: product } = await admin
    .from('products')
    .select('id, name, kind, farm_id')
    .eq('id', review.product_id)
    .maybeSingle();
  if (!product) return skipped('Reviewed product no longer exists.');

  const owner = await loadFarmOwner(admin, product.farm_id, 'reviews');
  if (isOutcome(owner)) return owner;

  const rating = Math.max(1, Math.min(5, Math.round(review.rating)));
  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  const author = review.author_name || 'A customer';

  return sendToFarmer(owner, (name) => ({
    subject: `New ${rating}-star review for ${product.name} · FarmDirect`,
    html: renderEmailShell(
      `New review for ${product.name}`,
      `Hi ${name}, ${author} just reviewed your produce.`,
      `<p style="margin:0 0 10px;font-size:22px;color:#d97706;letter-spacing:2px;">${stars}</p>` +
        (review.comment
          ? `<blockquote style="margin:0 0 12px;padding:12px 14px;background:#f8faf6;border-left:3px solid #193821;border-radius:6px;font-size:14px;color:#334155;">${escapeHtml(review.comment)}</blockquote>`
          : ''),
      { label: 'See the review', url: appUrl(productPath(product)) },
    ),
    text: [
      `Hi ${name},`,
      '',
      `${author} left a ${rating}-star review for ${product.name}.`,
      review.comment ? `"${review.comment}"` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  }));
}

async function stockAlert(admin: SupabaseClient, job: OutboxJob): Promise<Outcome> {
  const { data: product, error } = await admin
    .from('products')
    .select('id, name, kind, unit, quantity, farm_id')
    .eq('id', job.ref_id)
    .maybeSingle();
  if (error) return { status: 'failed', error: `Could not load product: ${error.message}` };
  if (!product) return skipped('Product no longer exists.');

  const owner = await loadFarmOwner(admin, product.farm_id, 'lowStock');
  if (isOutcome(owner)) return owner;

  const out = job.kind === 'out_of_stock';
  const left = Math.max(0, Number(job.data?.quantity ?? product.quantity ?? 0));
  const threshold = Number(job.data?.threshold ?? 5);
  const unit = product.unit || 'units';

  return sendToFarmer(owner, (name) => ({
    subject: out
      ? `${product.name} is sold out · FarmDirect`
      : `Low stock: ${product.name} (${left} ${unit} left) · FarmDirect`,
    html: renderEmailShell(
      out ? `${product.name} has sold out` : `${product.name} is running low`,
      out
        ? `Hi ${name}, your stock of ${product.name} has run out, so customers now see it as Not Available. Restock it to keep selling.`
        : `Hi ${name}, ${product.name} has dropped below your low-stock level of ${threshold} ${unit}.`,
      infoBox([
        ['Product', product.name],
        ['Remaining', `${left} ${unit}`],
        ['Your low-stock level', `${threshold} ${unit}`],
      ]),
      { label: 'Update stock', url: appUrl('/farmer?tab=products') },
    ),
    text: out
      ? `Hi ${name},\n\n${product.name} has sold out and now shows as Not Available. Restock it in your FarmDirect dashboard.`
      : `Hi ${name},\n\n${product.name} is running low: ${left} ${unit} left (your alert level is ${threshold}).`,
  }));
}

async function newProduct(admin: SupabaseClient, job: OutboxJob): Promise<Outcome> {
  const { data: product, error } = await admin
    .from('products')
    .select('id, name, kind, category, price, unit, image, description, status, farm_id')
    .eq('id', job.ref_id)
    .maybeSingle();
  if (error) return { status: 'failed', error: `Could not load product: ${error.message}` };
  if (!product) return skipped('Product no longer exists.');
  if (product.status !== 'live') return skipped(`Product is no longer live (status: ${product.status}).`);

  const { data: farm } = await admin.from('farms').select('name').eq('id', product.farm_id).maybeSingle();
  const farmName = farm?.name ?? 'a verified farm';

  const customers = await fetchProfiles(admin, { role: 'customer', status: 'active' });
  const recipients = customers
    .filter((c) => wantsNotification(c, 'offers', true))
    .map((c) => ({ email: (c.email ?? '').trim().toLowerCase(), name: c.full_name || '' }))
    .filter((r) => EMAIL_PATTERN.test(r.email));
  if (recipients.length === 0) return skipped('No active customers with "New produce" emails turned on.');

  const url = appUrl(productPath(product));
  const imageUrl = /^https:\/\//i.test(product.image ?? '') ? product.image : '';
  const description = String(product.description ?? '').slice(0, 280);
  const body =
    (imageUrl
      ? `<img src="${escapeHtml(imageUrl)}" alt="" style="width:100%;max-height:260px;object-fit:cover;border-radius:10px;margin-bottom:14px;">`
      : '') +
    infoBox([
      ['Produce', product.name],
      ['Farm', farmName],
      ['Price', `${formatNaira(product.price)} per ${product.unit || 'unit'}`],
    ]) +
    (description ? `<p style="margin:0;font-size:14px;line-height:1.55;color:#334155;">${escapeHtml(description)}</p>` : '');

  // One email per customer, so nobody sees anyone else's address. Small
  // batches keep us well inside Brevo's rate limits.
  let sent = 0;
  const errors: string[] = [];
  for (let i = 0; i < recipients.length; i += 10) {
    const batch = recipients.slice(i, i + 10);
    const results = await Promise.all(
      batch.map((r) =>
        sendEmail({
          to: [r.name ? { email: r.email, name: r.name } : { email: r.email }],
          subject: `New on FarmDirect: ${product.name} from ${farmName}`,
          html: renderEmailShell(
            `Fresh on FarmDirect: ${product.name}`,
            `${r.name ? `Hi ${r.name}, ` : ''}${farmName} just listed ${product.name}. Order before the Thursday cutoff for Sunday delivery.`,
            body,
            { label: 'Shop it now', url },
          ),
          text: `${farmName} just listed ${product.name} on FarmDirect for ${formatNaira(product.price)} per ${product.unit || 'unit'}.${url ? `\n\nShop it: ${url}` : ''}`,
        }),
      ),
    );
    for (const res of results) {
      if (res.ok) sent++;
      else if (res.error) errors.push(res.error);
    }
  }

  if (sent === 0) return { status: 'failed', error: errors[0] ?? 'All sends failed.' };
  // Partly sent: don't retry (that would email the same customers again).
  return {
    status: 'sent',
    recipients: sent,
    error: errors.length ? `${errors.length} of ${recipients.length} failed, e.g. ${errors[0]}` : '',
  };
}

/* -------------------------------- Runner -------------------------------- */

/**
 * Which queued event emails are actually sent. Purchase emails are separate
 * (see notifications.ts) and always on. The database still queues the other
 * kinds; they are recorded as 'skipped' so they can be switched back on here.
 */
const ENABLED_KINDS = new Set<OutboxJob['kind']>(['order_delivered', 'low_stock', 'new_product']);

async function handle(admin: SupabaseClient, job: OutboxJob): Promise<Outcome> {
  if (!ENABLED_KINDS.has(job.kind)) return skipped(`"${job.kind}" emails are turned off.`);
  switch (job.kind) {
    case 'order_delivered':
      return orderDelivered(admin, job);
    case 'new_review':
      return newReview(admin, job);
    case 'low_stock':
    case 'out_of_stock':
      return stockAlert(admin, job);
    case 'new_product':
      return newProduct(admin, job);
    default:
      return skipped(`Unknown job kind "${(job as OutboxJob).kind}".`);
  }
}

/**
 * Sends every queued event email (up to `maxJobs`). Safe to call from several
 * places at once: jobs are claimed atomically. Never throws.
 */
export async function processEmailOutbox(admin: SupabaseClient, maxJobs = 40): Promise<{ processed: number }> {
  let processed = 0;
  try {
    while (processed < maxJobs) {
      const { data, error } = await admin.rpc('claim_email_jobs', { p_limit: Math.min(10, maxJobs - processed) });
      if (error) {
        const hint = /claim_email_jobs|function|schema cache/i.test(error.message)
          ? ' (Run supabase/migrations/20261130150000_event_emails.sql on your database.)'
          : '';
        console.error(`[event-emails] Could not claim jobs: ${error.message}${hint}`);
        break;
      }
      const jobs = (data ?? []) as OutboxJob[];
      if (jobs.length === 0) break;

      for (const job of jobs) {
        let outcome: Outcome;
        try {
          outcome = await handle(admin, job);
        } catch (err) {
          outcome = { status: 'failed', error: `Unexpected error: ${String(err).slice(0, 300)}` };
        }
        const { error: saveError } = await admin
          .from('email_outbox')
          .update({
            status: outcome.status,
            error: (outcome.error ?? '').slice(0, 1000),
            recipients: outcome.recipients ?? 0,
            updated_at: new Date().toISOString(),
          })
          .eq('id', job.id);
        if (saveError) console.error(`[event-emails] Could not record job ${job.id}:`, saveError.message);
        console.info(`[event-emails] ${job.kind} ${job.ref_id}: ${outcome.status}${outcome.error ? ` (${outcome.error})` : ''}`);
        processed++;
      }
    }
  } catch (err) {
    console.error('[event-emails] Unexpected error:', err);
  }
  return { processed };
}

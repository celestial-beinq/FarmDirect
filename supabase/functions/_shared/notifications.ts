/**
 * Server-only transactional emails & in-app notifications for paid purchases.
 *
 * Uses Brevo Transactional Email API v3 (https://api.brevo.com/v3/smtp/email)
 * with secrets stored ONLY in Supabase Edge Function environment
 * (`BREVO_API_KEY`, `EMAIL_FROM`, `ADMIN_NOTIFICATION_EMAILS`).
 * Never import or expose these credentials in the browser.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { SITE_URL } from './server.ts';

interface OrderItemRow {
  title: string;
  detail: string;
  unit_price: number;
  qty: number;
}

interface OrderRow {
  id: string;
  code: string;
  customer_id: string;
  customer_name: string;
  farm_id: string;
  total: number;
  address: string;
  created_at: string;
  order_items: OrderItemRow[];
}

interface ProfileRow {
  id: string;
  role: string;
  full_name: string;
  email: string;
  status: string;
  settings: { notify?: Record<string, boolean> } | null;
}

interface FarmRow {
  id: string;
  owner_id: string | null;
  name: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function appUrl(path: string): string {
  if (!SITE_URL) return '';
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function renderEmailShell(heading: string, intro: string, bodyHtml: string, cta?: { label: string; url: string }): string {
  const ctaBlock = cta?.url
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#193821;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">${escapeHtml(cta.label)}</a></p>`
    : '';
  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f7f8f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111a14;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8e0;border-radius:12px;overflow:hidden;">
    <div style="background:#193821;color:#ffffff;padding:18px 24px;">
      <strong style="font-size:18px;letter-spacing:-0.01em;">FarmDirect</strong>
    </div>
    <div style="padding:24px;">
      <h1 style="margin:0 0 8px;font-size:20px;color:#111a14;">${escapeHtml(heading)}</h1>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#475569;">${escapeHtml(intro)}</p>
      ${bodyHtml}
      ${ctaBlock}
    </div>
    <div style="padding:14px 24px;background:#f8faf6;border-top:1px solid #e2e8e0;font-size:12px;color:#64748b;">
      FarmDirect · Fresh food straight from verified Nigerian farms.
    </div>
  </div>
</body>
</html>`;
}

function renderItemsTable(items: OrderItemRow[]): string {
  const rows = items
    .map(
      (item) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #eef2ec;font-size:14px;">
          <strong>${escapeHtml(item.title)}</strong>
          ${item.detail ? `<br><span style="color:#64748b;font-size:12px;">${escapeHtml(item.detail)}</span>` : ''}
        </td>
        <td style="padding:8px 12px;border-bottom:1px solid #eef2ec;font-size:14px;text-align:center;color:#475569;">×${item.qty}</td>
        <td style="padding:8px 0;border-bottom:1px solid #eef2ec;font-size:14px;text-align:right;font-weight:600;">${escapeHtml(formatNaira(item.unit_price * item.qty))}</td>
      </tr>`,
    )
    .join('');

  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;">
    <thead>
      <tr>
        <th style="text-align:left;font-size:12px;text-transform:uppercase;color:#64748b;padding-bottom:6px;border-bottom:1px solid #e2e8e0;">Item</th>
        <th style="text-align:center;font-size:12px;text-transform:uppercase;color:#64748b;padding-bottom:6px;border-bottom:1px solid #e2e8e0;">Qty</th>
        <th style="text-align:right;font-size:12px;text-transform:uppercase;color:#64748b;padding-bottom:6px;border-bottom:1px solid #e2e8e0;">Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

interface EmailRecipient {
  email: string;
  name?: string;
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseSender(rawFrom: string, fallbackName = 'FarmDirect'): { name: string; email: string } | null {
  const trimmed = stripOuterQuotes(rawFrom);
  const named = trimmed.match(/^(.+?)\s*<([^<>]+)>$/);
  if (named) {
    const email = named[2].trim();
    const name = named[1].trim().replace(/^["']|["']$/g, '') || fallbackName;
    return EMAIL_PATTERN.test(email) ? { name, email } : null;
  }
  if (EMAIL_PATTERN.test(trimmed)) {
    const name = stripOuterQuotes(Deno.env.get('EMAIL_FROM_NAME') ?? '') || fallbackName;
    return { name, email: trimmed };
  }
  return null;
}

function firstEnv(...names: string[]): string {
  for (const name of names) {
    const raw = Deno.env.get(name);
    if (!raw) continue;
    const val = stripOuterQuotes(raw);
    if (val) return val;
  }
  return '';
}

async function sendEmail(payload: {
  to: EmailRecipient[];
  subject: string;
  html: string;
  text: string;
}): Promise<boolean> {
  const apiKey = firstEnv('BREVO_API_KEY', 'BREVO_KEY', 'SENDINBLUE_API_KEY');
  const rawFrom = firstEnv('EMAIL_FROM', 'BREVO_SENDER_EMAIL', 'SENDER_EMAIL', 'MAIL_FROM', 'FROM_EMAIL');
  const sender = parseSender(rawFrom);

  const seen = new Set<string>();
  const recipients: EmailRecipient[] = [];
  for (const r of payload.to) {
    const email = r.email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email) || seen.has(email)) continue;
    seen.add(email);
    recipients.push(r.name?.trim() ? { email, name: r.name.trim().slice(0, 120) } : { email });
  }

  if (recipients.length === 0) return false;
  if (!apiKey || !sender) {
    const missing = [
      !apiKey ? 'BREVO_API_KEY' : '',
      !sender ? (rawFrom ? 'valid EMAIL_FROM' : 'EMAIL_FROM') : '',
    ].filter(Boolean);
    console.warn(
      `[notifications] Brevo email skipped for "${payload.subject}" (missing/invalid ${missing.join(' and ')} via \`supabase secrets set\`).`,
    );
    return false;
  }
  if (apiKey.startsWith('xsmtpsib-')) {
    console.error(
      `[notifications] BREVO_API_KEY starts with "xsmtpsib-" (an SMTP key). Use a Brevo v3 API key starting with "xkeysib-".`,
    );
    return false;
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: recipients,
        subject: payload.subject,
        htmlContent: payload.html,
        textContent: payload.text,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const hint =
        response.status === 401
          ? ' (Verify BREVO_API_KEY and disable IP blocking or authorize server IPs under Brevo -> Security -> Authorized IPs.)'
          : response.status === 400
            ? ' (Ensure EMAIL_FROM is a verified sender/domain in Brevo -> Senders & IP.)'
            : '';
      console.error(`[notifications] Brevo API failed (${response.status}): ${errText.slice(0, 400)}${hint}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[notifications] Brevo network error for "${payload.subject}":`, err);
    return false;
  }
}

const PROFILE_COLS_WITH_SETTINGS = 'id, role, full_name, email, status, settings';
const PROFILE_COLS_BASIC = 'id, role, full_name, email, status';

async function fetchProfiles(
  admin: SupabaseClient,
  mode: { role: 'admin'; status: 'active' } | { ids: string[] },
): Promise<ProfileRow[]> {
  if ('ids' in mode && mode.ids.length === 0) return [];
  const queryWith = (cols: string) => {
    const base = admin.from('profiles').select(cols);
    return 'ids' in mode
      ? base.in('id', mode.ids)
      : base.eq('role', mode.role).eq('status', mode.status);
  };
  let { data, error } = await queryWith(PROFILE_COLS_WITH_SETTINGS);
  if (error && /settings|column|schema cache/i.test(error.message)) {
    ({ data, error } = await queryWith(PROFILE_COLS_BASIC));
  }
  if (error) {
    console.error('[notifications] Failed to load profiles:', error.message);
    return [];
  }
  return (data ?? []) as ProfileRow[];
}

async function resolveUserEmail(admin: SupabaseClient, userId: string, profileEmail?: string): Promise<string> {
  const cleaned = (profileEmail ?? '').trim();
  if (EMAIL_PATTERN.test(cleaned)) return cleaned;
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error) {
    console.error(`[notifications] Failed to look up auth email for user ${userId}:`, error.message);
  }
  return (data.user?.email ?? '').trim();
}

function wantsNotification(profile: ProfileRow | undefined, topic: string, defaultOn = true): boolean {
  const value = profile?.settings?.notify?.[topic];
  return typeof value === 'boolean' ? value : defaultOn;
}

/**
 * Sends purchase confirmation email to the buyer, new-order alert emails to
 * each affected farmer, new-sale alert emails to active admins, and writes
 * in-app notification records.
 *
 * Uses `payments.notified_at IS NULL` as an atomic idempotency claim so a
 * payment confirmed by both `verify-payment` and `paystack-webhook` only ever
 * triggers one set of notifications.
 */
export async function notifyPaidPurchase(admin: SupabaseClient, reference: string): Promise<void> {
  try {
    // Atomic claim: only the first caller to flip notified_at from NULL proceeds.
    const { data: payment, error: claimError } = await admin
      .from('payments')
      .update({ notified_at: new Date().toISOString() })
      .eq('reference', reference)
      .eq('status', 'success')
      .is('notified_at', null)
      .select('id, customer_id, reference, amount, paid_at')
      .maybeSingle();

    if (claimError) {
      const hint = /notified_at|column/i.test(claimError.message)
        ? ' (Run supabase/migrations/20261128150000_purchase_notifications.sql on your database.)'
        : '';
      console.error('[notifications] Failed to claim payment notification lock:', claimError.message + hint);
      return;
    }
    if (!payment) return;

    const { data: ordersData, error: ordersError } = await admin
      .from('orders')
      .select('id, code, customer_id, customer_name, farm_id, total, address, created_at, order_items(title, detail, unit_price, qty)')
      .eq('payment_id', payment.id);

    if (ordersError || !ordersData?.length) {
      console.error('[notifications] Could not load orders for payment', payment.id, ordersError?.message);
      await admin.from('payments').update({ notified_at: null }).eq('id', payment.id);
      return;
    }
    const orders = ordersData as unknown as OrderRow[];

    const farmIds = [...new Set(orders.map((o) => o.farm_id))];
    const { data: farmsData, error: farmsError } = await admin
      .from('farms')
      .select('id, owner_id, name')
      .in('id', farmIds);
    if (farmsError) {
      console.error('[notifications] Failed to load farms:', farmsError.message);
    }
    const farmById = new Map<string, FarmRow>((farmsData ?? []).map((f: FarmRow) => [f.id, f]));

    const adminProfiles = await fetchProfiles(admin, { role: 'admin', status: 'active' });

    const ownerIds = [...new Set([...farmById.values()].map((f) => f.owner_id).filter(Boolean))] as string[];
    const lookupIds = [...new Set([payment.customer_id, ...ownerIds])];
    const peopleData = await fetchProfiles(admin, { ids: lookupIds });
    const profileById = new Map<string, ProfileRow>(peopleData.map((p) => [p.id, p]));

    const buyer = profileById.get(payment.customer_id);
    const buyerName = (buyer?.full_name || orders[0].customer_name || 'Customer').trim();
    const buyerEmail = await resolveUserEmail(admin, payment.customer_id, buyer?.email);
    const orderCodes = orders.map((o) => o.code).join(', ');
    const allItems = orders.flatMap((o) => o.order_items ?? []);
    const totalItemCount = allItems.reduce((sum, i) => sum + i.qty, 0);
    const deliveryAddress = orders[0].address || 'Not provided';

    // 1. Store in-app notifications for buyer, farmers, and active admins.
    const inAppRows: Array<{
      user_id: string;
      kind: 'order_confirmation' | 'new_order' | 'new_sale';
      title: string;
      body: string;
      link: string;
    }> = [];

    const confirmationTitle = `Order confirmed (${orderCodes})`;
    inAppRows.push({
      user_id: payment.customer_id,
      kind: 'order_confirmation',
      title: confirmationTitle,
      body: `Payment of ${formatNaira(payment.amount)} received for ${totalItemCount} item(s).`,
      link: '/account?tab=orders',
    });

    for (const order of orders) {
      const farm = farmById.get(order.farm_id);
      if (farm?.owner_id) {
        const summary = (order.order_items ?? []).map((i) => `${i.title} ×${i.qty}`).join(', ');
        inAppRows.push({
          user_id: farm.owner_id,
          kind: 'new_order',
          title: `New paid order ${order.code} (${formatNaira(order.total)})`,
          body: `${buyerName} ordered ${summary || 'produce'}.`,
          link: '/farmer?tab=orders',
        });
      }
    }

    const farmNames = [...new Set(orders.map((o) => farmById.get(o.farm_id)?.name ?? 'Farm'))].join(', ');
    for (const adm of adminProfiles) {
      inAppRows.push({
        user_id: adm.id,
        kind: 'new_sale',
        title: `New sale: ${formatNaira(payment.amount)} (${orderCodes})`,
        body: `${buyerName} paid for ${totalItemCount} item(s) from ${farmNames}.`,
        link: '/admin?tab=orders',
      });
    }

    if (inAppRows.length > 0) {
      const { data: existingNotif } = await admin
        .from('notifications')
        .select('id')
        .eq('user_id', payment.customer_id)
        .eq('kind', 'order_confirmation')
        .eq('title', confirmationTitle)
        .limit(1)
        .maybeSingle();

      if (!existingNotif) {
        const { error: notifError } = await admin.from('notifications').insert(inAppRows);
        if (notifError) {
          console.error('[notifications] Failed to save in-app notifications:', notifError.message);
        }
      }
    }

    // 2. Dispatch transactional emails in parallel.
    const emailTasks: Promise<boolean>[] = [];

    // 2a. Buyer confirmation receipt email
    if (!buyerEmail) {
      console.warn(`[notifications] Skipping buyer email for ${reference}: no email found for user ${payment.customer_id}.`);
    } else {
      const buyerDetails = `
        <div style="background:#f8faf6;border:1px solid #e2e8e0;border-radius:8px;padding:14px;margin-bottom:16px;font-size:13px;line-height:1.6;">
          <div><strong>Order(s):</strong> ${escapeHtml(orderCodes)}</div>
          <div><strong>Payment reference:</strong> ${escapeHtml(payment.reference)}</div>
          <div><strong>Total paid:</strong> ${escapeHtml(formatNaira(payment.amount))}</div>
          <div><strong>Delivery address:</strong> ${escapeHtml(deliveryAddress)}</div>
          <div><strong>Delivery window:</strong> Sunday (harvested to order after Thursday cutoff)</div>
        </div>
        ${renderItemsTable(allItems)}
      `;
      const buyerText = [
        `Hi ${buyerName},`,
        '',
        `Thank you for your FarmDirect order (${orderCodes}).`,
        `Total paid: ${formatNaira(payment.amount)} (Ref: ${payment.reference})`,
        `Delivery address: ${deliveryAddress}`,
        '',
        'Items:',
        ...allItems.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ''} x${i.qty}: ${formatNaira(i.unit_price * i.qty)}`),
        '',
        appUrl('/account?tab=orders') ? `Track your order: ${appUrl('/account?tab=orders')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      emailTasks.push(
        sendEmail({
          to: [{ email: buyerEmail, name: buyerName }],
          subject: `Order confirmed — ${orderCodes} · FarmDirect`,
          html: renderEmailShell(
            `Thank you, ${buyerName}! Your order is confirmed`,
            'We have received your payment and notified the farm(s) to prepare your harvest.',
            buyerDetails,
            { label: 'View your orders', url: appUrl('/account?tab=orders') },
          ),
          text: buyerText,
        }),
      );
    }

    // 2b. Farmer new-order email(s)
    for (const order of orders) {
      const farm = farmById.get(order.farm_id);
      if (!farm?.owner_id) {
        console.info(`[notifications] Skipping farmer email for ${order.code}: farm ${order.farm_id} has no owner_id (sample farm).`);
        continue;
      }
      const owner = profileById.get(farm.owner_id);
      if (owner && owner.status !== 'active') continue;
      if (!wantsNotification(owner, 'newOrders', true)) continue;

      const farmerEmail = await resolveUserEmail(admin, farm.owner_id, owner?.email);
      if (!farmerEmail) {
        console.warn(`[notifications] Skipping farmer email for ${order.code}: no email found for owner ${farm.owner_id}.`);
        continue;
      }

      const orderItems = order.order_items ?? [];
      const farmerDetails = `
        <div style="background:#f8faf6;border:1px solid #e2e8e0;border-radius:8px;padding:14px;margin-bottom:16px;font-size:13px;line-height:1.6;">
          <div><strong>Farm:</strong> ${escapeHtml(farm.name)}</div>
          <div><strong>Order code:</strong> ${escapeHtml(order.code)}</div>
          <div><strong>Customer:</strong> ${escapeHtml(buyerName)}</div>
          <div><strong>Delivery address:</strong> ${escapeHtml(order.address || deliveryAddress)}</div>
          <div><strong>Order total:</strong> ${escapeHtml(formatNaira(order.total))}</div>
        </div>
        ${renderItemsTable(orderItems)}
      `;
      const farmerText = [
        `Hello ${owner?.full_name || farm.name},`,
        '',
        `You have a new paid order (${order.code}) on FarmDirect.`,
        `Customer: ${buyerName}`,
        `Total: ${formatNaira(order.total)}`,
        `Delivery address: ${order.address || deliveryAddress}`,
        '',
        'Items to fulfil:',
        ...orderItems.map((i) => `- ${i.title}${i.detail ? ` (${i.detail})` : ''} x${i.qty}: ${formatNaira(i.unit_price * i.qty)}`),
        '',
        appUrl('/farmer?tab=orders') ? `Manage order: ${appUrl('/farmer?tab=orders')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      emailTasks.push(
        sendEmail({
          to: [{ email: farmerEmail, name: owner?.full_name || farm.name }],
          subject: `New paid order ${order.code} (${formatNaira(order.total)}) · FarmDirect`,
          html: renderEmailShell(
            `New paid order for ${farm.name}`,
            `Payment has been verified. Please confirm and prepare order ${order.code} for Sunday delivery.`,
            farmerDetails,
            { label: 'Confirm order in dashboard', url: appUrl('/farmer?tab=orders') },
          ),
          text: farmerText,
        }),
      );
    }

    // 2c. Admin new-sale email(s)
    const extraAdminEmails = firstEnv('ADMIN_NOTIFICATION_EMAILS', 'ADMIN_EMAILS', 'ADMIN_EMAIL')
      .split(',')
      .map((e) => e.trim())
      .filter((e) => EMAIL_PATTERN.test(e));
    const resolvedAdminEmails = await Promise.all(
      adminProfiles
        .filter((a) => wantsNotification(a, 'newSales', true))
        .map((a) => resolveUserEmail(admin, a.id, a.email)),
    );
    const adminEmails = [
      ...new Set([
        ...resolvedAdminEmails.filter((e) => EMAIL_PATTERN.test(e)),
        ...extraAdminEmails,
      ]),
    ];

    if (adminEmails.length === 0) {
      console.warn(
        `[notifications] Skipping admin email for ${reference}: no active admin profiles (role='admin', status='active') and no ADMIN_NOTIFICATION_EMAILS set.`,
      );
    } else {
      const breakdownRows = orders
        .map((o) => {
          const farmName = farmById.get(o.farm_id)?.name ?? 'Farm';
          return `<li><strong>${escapeHtml(o.code)}</strong> — ${escapeHtml(farmName)}: ${escapeHtml(formatNaira(o.total))} (${o.order_items?.length ?? 0} line(s))</li>`;
        })
        .join('');
      const adminDetails = `
        <div style="background:#f8faf6;border:1px solid #e2e8e0;border-radius:8px;padding:14px;margin-bottom:16px;font-size:13px;line-height:1.6;">
          <div><strong>Total sale:</strong> ${escapeHtml(formatNaira(payment.amount))}</div>
          <div><strong>Payment ref:</strong> ${escapeHtml(payment.reference)}</div>
          <div><strong>Customer:</strong> ${escapeHtml(buyerName)}${buyerEmail ? ` (${escapeHtml(buyerEmail)})` : ''}</div>
          <div><strong>Delivery address:</strong> ${escapeHtml(deliveryAddress)}</div>
        </div>
        <p style="margin:0 0 6px;font-size:13px;font-weight:600;">Orders created:</p>
        <ul style="margin:0 0 14px;padding-left:18px;font-size:13px;color:#334155;">${breakdownRows}</ul>
        ${renderItemsTable(allItems)}
      `;
      const adminText = [
        `New sale on FarmDirect: ${formatNaira(payment.amount)}`,
        `Reference: ${payment.reference}`,
        `Customer: ${buyerName}${buyerEmail ? ` (${buyerEmail})` : ''}`,
        `Delivery address: ${deliveryAddress}`,
        '',
        'Orders:',
        ...orders.map((o) => `- ${o.code} (${farmById.get(o.farm_id)?.name ?? 'Farm'}): ${formatNaira(o.total)}`),
        '',
        appUrl('/admin?tab=orders') ? `Open Admin Orders: ${appUrl('/admin?tab=orders')}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      emailTasks.push(
        sendEmail({
          to: adminEmails.map((email) => ({ email })),
          subject: `New sale: ${formatNaira(payment.amount)} (${orderCodes}) · FarmDirect`,
          html: renderEmailShell(
            `New marketplace sale: ${formatNaira(payment.amount)}`,
            `A customer payment was just confirmed by Paystack.`,
            adminDetails,
            { label: 'View sale in Admin Dashboard', url: appUrl('/admin?tab=orders') },
          ),
          text: adminText,
        }),
      );
    }

    const results = await Promise.all(emailTasks);
    if (results.length > 0 && results.every((ok) => !ok)) {
      console.warn(
        `[notifications] All ${results.length} email send(s) failed or were skipped for ${reference}; clearing notified_at so a retry can re-attempt.`,
      );
      await admin.from('payments').update({ notified_at: null }).eq('id', payment.id);
    }
  } catch (error) {
    console.error('[notifications] Unexpected error notifying purchase:', error);
  }
}

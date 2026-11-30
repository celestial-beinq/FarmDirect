/**
 * POST /functions/v1/send-notifications
 *
 * Sends any queued event emails (order delivered, new review, low/out of
 * stock, new produce). The app calls this right after an action that may
 * have queued one; it takes no input and only ever drains the server-side
 * queue, so any signed-in user may trigger it.
 */
import { processEmailOutbox } from '../_shared/event-emails.ts';
import { adminClient, json, rateLimit, requireUser, serve } from '../_shared/server.ts';

serve(async (req) => {
  const user = await requireUser(req);
  const admin = adminClient();
  await rateLimit(admin, `send-notifications:${user.id}`, 30, 60);
  const { processed } = await processEmailOutbox(admin);
  return json(req, 200, { processed });
});

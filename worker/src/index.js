/* MyPolarBase verification worker (AIorSI)
 * Principle: never trust the browser. Only PayPal's server responses
 * create entitlements. Tokens are HMAC-signed here; the static page
 * only presents them.
 *
 * Secrets (wrangler secret put):
 *   PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, TOKEN_SIGNING_KEY,
 *   PAYPAL_WEBHOOK_ID
 * Vars: PAYPAL_ENV = "live" | "sandbox", RENT_PLAN_ID
 * KV binding: ORDERS (captured order ids + subscription states)
 */

const ITEMS = {
  ramen: { amount: '3.00', name: 'POLAR~AMEN - One Bowl' },
  hotbar: { amount: '2.00', name: 'Korean Hot Bar Snack' },
  cocoa: { amount: '2.00', name: 'Hot Chocolate - One Cup' },
};
const SITE = 'https://jjoljjol.github.io/mypolarbase/';
const CORS = {
  'Access-Control-Allow-Origin': 'https://jjoljjol.github.io',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}
function paypalBase(env) {
  return env.PAYPAL_ENV === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
}
async function paypalToken(env) {
  const res = await fetch(paypalBase(env) + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_CLIENT_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error('paypal auth failed');
  return (await res.json()).access_token;
}
async function paypal(env, path, opts = {}) {
  const token = await paypalToken(env);
  const res = await fetch(paypalBase(env) + path, {
    ...opts,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/* ---------- entitlement tokens (HMAC-SHA256) ---------- */
function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sign(env, payload) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.TOKEN_SIGNING_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return body + '.' + b64url(sig);
}
async function verify(env, token) {
  if (!token || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.TOKEN_SIGNING_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  let sigBytes;
  try {
    const b64 = sig.replace(/-/g, '+').replace(/_/g, '/');
    sigBytes = Uint8Array.from(
      atob(b64 + '='.repeat((4 - b64.length % 4) % 4)), (c) => c.charCodeAt(0));
  } catch { return null; }
  const ok = await crypto.subtle.verify(
    'HMAC', key, sigBytes, new TextEncoder().encode(body));
  if (!ok) return null;
  let payload;
  try {
    const bb = body.replace(/-/g, '+').replace(/_/g, '/');
    payload = JSON.parse(atob(bb + '='.repeat((4 - bb.length % 4) % 4)));
  } catch { return null; }
  if (!payload.exp || Date.now() / 1000 > payload.exp) return null;
  return payload;
}
function jti() {
  return [...crypto.getRandomValues(new Uint8Array(12))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    /* ---- create order: amount is fixed here, never from the browser ---- */
    if (req.method === 'POST' && url.pathname === '/api/orders') {
      const { item } = await req.json().catch(() => ({}));
      const spec = ITEMS[item];
      if (!spec) return json({ error: 'unknown item' }, 400);
      const { ok, data } = await paypal(env, '/v2/checkout/orders', {
        method: 'POST',
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [{
            reference_id: item,
            description: spec.name + ' — digital virtual experience, no food delivery',
            amount: { currency_code: 'USD', value: spec.amount },
          }],
          application_context: {
            brand_name: 'AIorSI',
            shipping_preference: 'NO_SHIPPING',
            user_action: 'PAY_NOW',
            return_url: SITE + '?orderReturn=1',
            cancel_url: SITE,
          },
        }),
      });
      if (!ok) return json({ error: 'order create failed' }, 502);
      const approve = (data.links || []).find((l) => l.rel === 'approve');
      await env.ORDERS.put('order:' + data.id,
        JSON.stringify({ item, status: 'created', ts: Date.now() }),
        { expirationTtl: 86400 });
      return json({ orderId: data.id, approveUrl: approve && approve.href });
    }

    /* ---- capture: only a COMPLETED capture with matching amount pays ---- */
    const cap = url.pathname.match(/^\/api\/orders\/([\w-]+)\/capture$/);
    if (req.method === 'POST' && cap) {
      const orderId = cap[1];
      const rec = await env.ORDERS.get('order:' + orderId, 'json');
      if (!rec) return json({ error: 'unknown order' }, 404);
      if (rec.status === 'captured') return json({ error: 'already captured' }, 409);
      const { ok, data } = await paypal(
        env, `/v2/checkout/orders/${orderId}/capture`, { method: 'POST', body: '{}' });
      const unit = data.purchase_units && data.purchase_units[0];
      const capture = unit && unit.payments && unit.payments.captures
        && unit.payments.captures[0];
      const paid = ok && data.status === 'COMPLETED' && capture
        && capture.amount.currency_code === 'USD'
        && capture.amount.value === ITEMS[rec.item].amount;
      if (!paid) return json({ error: 'payment not completed' }, 402);
      await env.ORDERS.put('order:' + orderId,
        JSON.stringify({ ...rec, status: 'captured', captureId: capture.id }),
        { expirationTtl: 86400 * 30 });
      const token = await sign(env, {
        kind: 'bowl', item: rec.item, jti: jti(),
        exp: Math.floor(Date.now() / 1000) + 86400,
      });
      return json({ token, item: rec.item });
    }

    /* ---- subscription verify: ask PayPal, not the browser ---- */
    if (req.method === 'POST' && url.pathname === '/api/subscriptions/verify') {
      const { subscriptionId } = await req.json().catch(() => ({}));
      if (!subscriptionId) return json({ error: 'missing subscriptionId' }, 400);
      const { ok, data } = await paypal(
        env, `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`);
      const active = ok && data.status === 'ACTIVE'
        && (!env.RENT_PLAN_ID || data.plan_id === env.RENT_PLAN_ID);
      if (!active) return json({ error: 'subscription not active' }, 402);
      await env.ORDERS.put('sub:' + subscriptionId,
        JSON.stringify({ status: 'ACTIVE', ts: Date.now() }));
      const token = await sign(env, {
        kind: 'tenant', sub: subscriptionId, jti: jti(),
        exp: Math.floor(Date.now() / 1000) + 86400, /* re-verify daily */
      });
      return json({ token });
    }

    /* ---- entitlement check / tenant re-verification ---- */
    if (req.method === 'GET' && url.pathname === '/api/entitlement') {
      const auth = req.headers.get('Authorization') || '';
      const payload = await verify(env, auth.replace(/^Bearer /, ''));
      if (!payload) return json({ valid: false }, 401);
      if (payload.kind === 'tenant') {
        const rec = await env.ORDERS.get('sub:' + payload.sub, 'json');
        if (rec && rec.status !== 'ACTIVE') return json({ valid: false }, 401);
      }
      return json({ valid: true, kind: payload.kind, item: payload.item || null });
    }

    /* ---- PayPal webhook: subscription lifecycle ---- */
    if (req.method === 'POST' && url.pathname === '/api/paypal/webhook') {
      const raw = await req.text();
      const event = JSON.parse(raw || '{}');
      const { ok, data } = await paypal(env, '/v1/notifications/verify-webhook-signature', {
        method: 'POST',
        body: JSON.stringify({
          auth_algo: req.headers.get('paypal-auth-algo'),
          cert_url: req.headers.get('paypal-cert-url'),
          transmission_id: req.headers.get('paypal-transmission-id'),
          transmission_sig: req.headers.get('paypal-transmission-sig'),
          transmission_time: req.headers.get('paypal-transmission-time'),
          webhook_id: env.PAYPAL_WEBHOOK_ID,
          webhook_event: event,
        }),
      });
      if (!ok || data.verification_status !== 'SUCCESS') {
        return json({ error: 'bad signature' }, 401);
      }
      const subId = event.resource && event.resource.id;
      const dead = ['BILLING.SUBSCRIPTION.CANCELLED',
        'BILLING.SUBSCRIPTION.SUSPENDED', 'BILLING.SUBSCRIPTION.EXPIRED'];
      if (subId && dead.includes(event.event_type)) {
        await env.ORDERS.put('sub:' + subId,
          JSON.stringify({ status: event.event_type.split('.').pop(), ts: Date.now() }));
      }
      return json({ received: true });
    }

    return json({ error: 'not found' }, 404);
  },
};

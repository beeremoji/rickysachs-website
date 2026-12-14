// Ricky Sachs - API auf Cloudflare Workers (ersetzt die Vercel-Funktionen in /api)
//
// Routen:
//   POST /api/webhook     Booking-Formular -> HubSpot (Kontakt, Deal, Notiz)
//   POST /api/booking     Booking-Formular (EPK, Venue) -> E-Mail via Resend
//   POST /api/newsletter  Newsletter-Anmeldung -> MailerLite (Double Opt-in)
//   GET  /api/health      Statusprüfung für UptimeRobot
//   Cron 07:00 UTC        Tagesbericht per E-Mail
//
// Secrets (wrangler secret put ...): HUBSPOT_TOKEN, RESEND_API_KEY, MAILERLITE_TOKEN,
// TURNSTILE_SECRET, UPTIMEROBOT_API_KEY (optional)
// KV-Binding STATS (optional): Tageszähler für den Bericht

const ALLOWED_ORIGIN = 'https://rickysachs.com';
const HUBSPOT_API = 'https://api.hubapi.com';
const DEAL_STAGE = 'presentationscheduled'; // Reply
const DEAL_PIPELINE = 'default';
const OWNER_ID = '88607418'; // Erik Sachs
const NEWSLETTER_GROUP_ID = '184913941764245406';
const MAX_BODY_BYTES = 10240;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const route = url.pathname.replace(/\/+$/, '');

    if (route === '/api/health') {
      return json({ status: 'ok', ts: new Date().toISOString() }, 200, {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
    }

    const handlers = { '/api/webhook': handleWebhook, '/api/booking': handleBooking, '/api/newsletter': handleNewsletter };
    const handler = handlers[route];
    if (!handler) return json({ error: 'Not found' }, 404);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405, cors());

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const name = route.slice(5);

    const len = parseInt(request.headers.get('content-length') || '0', 10);
    if (len > MAX_BODY_BYTES) {
      ctx.waitUntil(count(env, 'body_too_large'));
      return json({ ok: false, error: 'Payload too large' }, 413, cors());
    }

    const limit = route === '/api/newsletter' ? 3 : 5;
    if (isRateLimited(`${name}:${ip}`, limit, 3_600_000)) {
      ctx.waitUntil(count(env, 'rate_limit'));
      return json({ ok: false, error: 'Too many requests.' }, 429, cors());
    }

    let body;
    try {
      const text = await request.text();
      if (text.length > MAX_BODY_BYTES) return json({ ok: false, error: 'Payload too large' }, 413, cors());
      body = JSON.parse(text || '{}');
    } catch {
      return json({ ok: false, error: 'Invalid JSON' }, 400, cors());
    }

    try {
      return await handler(body, ip, env, ctx);
    } catch (err) {
      console.error(`[${name}]`, err.message);
      return json({ ok: false, error: 'Server error' }, 500, cors());
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(dailyReport(env));
  },
};

// ---------- Booking -> HubSpot ----------

async function handleWebhook(raw, ip, env, ctx) {
  const d = raw.data || raw;

  if (!(await verifyTurnstile(d.turnstileToken, ip, env))) {
    ctx.waitUntil(count(env, 'captcha_fail'));
    return json({ ok: false, error: 'Captcha-Verifizierung fehlgeschlagen.' }, 403, cors());
  }

  const f = {
    name: sanitize(d.name, 150),
    email: sanitize(d.email, 254),
    event_type: sanitize(d.event_type, 100),
    event_date: sanitize(d.event_date, 100),
    venue: sanitize(d.venue, 200),
    guest_count: sanitize(d.guest_count, 50),
    pa_system: sanitize(d.pa_system, 50),
    location_type: sanitize(d.location_type, 50),
    phone: sanitize(d.phone, 30),
    message: sanitize(d.message, 1000),
  };
  if (!f.email || !EMAIL_RE.test(f.email)) return json({ ok: false, error: 'Missing or invalid email' }, 400, cors());

  const headers = { Authorization: `Bearer ${env.HUBSPOT_TOKEN}`, 'Content-Type': 'application/json' };

  const contactId = await findOrCreateContact(f, headers);
  const dealId = await createDeal(f, headers);
  await associateDealToContact(dealId, contactId, headers);

  const noteLines = [
    'BOOKING ANFRAGE - rickysachs.com',
    '',
    f.name && `Name: ${f.name}`,
    f.email && `E-Mail: ${f.email}`,
    f.phone && `Telefon: ${f.phone}`,
    '',
    f.event_type && `Art: ${f.event_type}`,
    f.event_date && `Datum: ${f.event_date}`,
    f.venue && `Ort / Venue: ${f.venue}`,
    f.guest_count && `Gäste: ${f.guest_count}`,
    f.pa_system && `PA vorhanden: ${f.pa_system}`,
    f.location_type && `Indoor / Outdoor: ${f.location_type}`,
    f.message && `\nNachricht: ${f.message}`,
  ].filter(v => v !== false && v !== '');
  await createNote(noteLines.join('\n'), contactId, dealId, headers);

  ctx.waitUntil(count(env, 'bookings'));
  return json({ ok: true, dealId, contactId }, 200, cors());
}

async function findOrCreateContact({ name, email, phone }, headers) {
  const search = await hubspot('/crm/v3/objects/contacts/search', headers, {
    filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }],
    properties: ['email'],
    limit: 1,
  });

  const parts = name.trim().split(' ');
  const props = { firstname: parts[0] || name, lastname: parts.slice(1).join(' '), ...(phone && { phone }) };

  if (search.results?.length > 0) {
    const id = search.results[0].id;
    // Name/Telefon immer aktualisieren, auch wenn der Kontakt schon existiert
    await fetch(`${HUBSPOT_API}/crm/v3/objects/contacts/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ properties: props }) });
    return id;
  }

  const contact = await hubspot('/crm/v3/objects/contacts', headers, { properties: { email, ...props } });
  return contact.id;
}

async function createDeal(d, headers) {
  const dealname = [d.event_type, d.venue, d.event_date]
    .filter(v => v && v !== 'offen' && v !== 'nicht angegeben')
    .join(' - ') || 'Website Booking Anfrage';

  const lines = [
    d.event_type && `Art: ${d.event_type}`,
    d.event_date && `Datum: ${d.event_date}`,
    d.venue && `Ort: ${d.venue}`,
    d.guest_count && `Gäste: ${d.guest_count}`,
    d.pa_system && `PA: ${d.pa_system}`,
    d.location_type && `Location: ${d.location_type}`,
    d.phone && `Telefon: ${d.phone}`,
    d.message && `Nachricht: ${d.message}`,
  ].filter(Boolean);

  const deal = await hubspot('/crm/v3/objects/deals', headers, {
    properties: {
      dealname,
      dealstage: DEAL_STAGE,
      pipeline: DEAL_PIPELINE,
      description: lines.join('\n'),
      hubspot_owner_id: OWNER_ID,
    },
  });
  return deal.id;
}

async function createNote(body, contactId, dealId, headers) {
  const note = await hubspot('/crm/v3/objects/notes', headers, {
    properties: { hs_note_body: body, hs_timestamp: new Date().toISOString() },
  });
  // Notiz -> Kontakt (Typ 202) und Notiz -> Deal (Typ 214)
  const assocUrl = (type, toId, typeId) => `${HUBSPOT_API}/crm/v3/objects/notes/${note.id}/associations/${type}/${toId}/${typeId}`;
  await Promise.all([
    fetch(assocUrl('contacts', contactId, 202), { method: 'PUT', headers }),
    fetch(assocUrl('deals', dealId, 214), { method: 'PUT', headers }),
  ]);
}

async function associateDealToContact(dealId, contactId, headers) {
  const res = await fetch(`${HUBSPOT_API}/crm/v3/objects/deals/${dealId}/associations/contacts/${contactId}/3`, { method: 'PUT', headers });
  if (!res.ok) console.error('[association]', await res.text());
}

async function hubspot(path, headers, body) {
  const res = await fetch(`${HUBSPOT_API}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`HubSpot ${path}: ${JSON.stringify(data)}`);
  return data;
}

// ---------- Booking -> E-Mail (Resend) ----------

async function handleBooking(raw, ip, env, ctx) {
  if (!(await verifyTurnstile(raw.turnstileToken, ip, env))) {
    ctx.waitUntil(count(env, 'captcha_fail'));
    return json({ ok: false, error: 'Captcha-Verifizierung fehlgeschlagen.' }, 403, cors());
  }

  const email = sanitize(raw.email, 254);
  if (!email || !EMAIL_RE.test(email)) return json({ ok: false, error: 'Missing or invalid email' }, 400, cors());

  const eventType = sanitize(raw.eventType, 100);
  const datum = sanitize(raw.datum, 100);
  const ort = sanitize(raw.ort, 200);
  const guests = sanitize(raw.guests, 50);
  const pa = sanitize(raw.pa, 50);
  const location_type = sanitize(raw.location_type, 50);
  const name = sanitize(raw.name, 150);
  const tel = sanitize(raw.tel, 30);
  const msg = sanitize(raw.msg, 1000);

  const row = (label, value) => `<tr><td style="padding:6px 12px 6px 0;color:#888;white-space:nowrap;">${label}</td><td style="padding:6px 0;">${value || '-'}</td></tr>`;
  const html = `
    <h2 style="font-family:sans-serif;color:#3A2416;">Neue Booking-Anfrage</h2>
    <table style="font-family:sans-serif;font-size:14px;border-collapse:collapse;width:100%;max-width:520px;">
      ${row('Art', eventType)}${row('Datum', datum)}${row('Ort', ort)}${row('Gäste', guests)}${row('PA', pa)}${row('Location', location_type)}
      <tr><td colspan="2" style="padding-top:16px;"></td></tr>
      ${row('Name', name)}${row('E-Mail', `<a href="mailto:${email}">${email}</a>`)}${row('Telefon', tel)}
      ${msg ? `<tr><td style="padding:6px 12px 6px 0;color:#888;vertical-align:top;">Nachricht</td><td style="padding:6px 0;">${msg.replace(/\n/g, '<br>')}</td></tr>` : ''}
    </table>
    <p style="font-family:sans-serif;font-size:12px;color:#aaa;margin-top:24px;">Gesendet von rickysachs.com</p>
  `;

  await sendMail(env, {
    from: 'Booking <booking@rickysachs.com>',
    to: ['booking@rickysachs.com'],
    reply_to: email,
    subject: `Booking-Anfrage: ${eventType || 'Neue Anfrage'} - ${name || email}`,
    html,
  });

  ctx.waitUntil(count(env, 'bookings'));
  return json({ ok: true }, 200, cors());
}

// ---------- Newsletter -> MailerLite ----------

async function handleNewsletter(body, ip, env, ctx) {
  if (!(await verifyTurnstile(body['cf-turnstile-response'], ip, env))) {
    ctx.waitUntil(count(env, 'captcha_fail'));
    return json({ ok: false, error: 'CAPTCHA verification failed.' }, 403, cors());
  }

  const email = sanitize(body.email, 254);
  if (!email || !EMAIL_RE.test(email)) return json({ ok: false, error: 'Invalid email' }, 400, cors());

  const res = await fetch('https://connect.mailerlite.com/api/subscribers', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.MAILERLITE_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, groups: [NEWSLETTER_GROUP_ID] }),
  });
  if (!res.ok) throw new Error(`MailerLite ${res.status}: ${await res.text()}`);

  ctx.waitUntil(count(env, 'newsletters'));
  return json({ ok: true }, 200, cors());
}

// ---------- Tagesbericht ----------

async function dailyReport(env) {
  const now = new Date();
  const today = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);

  let stats = null;
  if (env.STATS) {
    try { stats = (await env.STATS.get(yesterday, 'json')) || {}; } catch (e) { console.error('[daily-report] KV', e.message); }
  }
  const n = key => (stats ? stats[key] || 0 : null);

  let uptimeStatus = 'Nicht abgerufen';
  if (env.UPTIMEROBOT_API_KEY) {
    try {
      const res = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `api_key=${env.UPTIMEROBOT_API_KEY}&format=json`,
      });
      const monitors = (await res.json()).monitors || [];
      uptimeStatus = monitors.every(m => m.status === 2) ? '✅ Alle Seiten online' : '⚠️ Ausfall erkannt';
    } catch {
      uptimeStatus = 'Nicht abgerufen';
    }
  }

  const security = stats ? n('rate_limit') + n('captcha_fail') + n('body_too_large') : null;
  const show = v => (v === null ? 'nicht erfasst' : v);
  const statusLine = security === null ? 'nicht erfasst'
    : security === 0 ? '✅ Keine Auffälligkeiten'
    : `⚠️ ${security} Ereignis${security !== 1 ? 'se' : ''} erkannt`;
  const eventLines = stats ? [
    n('rate_limit') > 0 ? `<li>${n('rate_limit')}x Rate-Limit erreicht</li>` : '',
    n('captcha_fail') > 0 ? `<li>${n('captcha_fail')}x CAPTCHA-Fehler</li>` : '',
    n('body_too_large') > 0 ? `<li>${n('body_too_large')}x zu großer Request</li>` : '',
  ].join('') : '';

  const html = `
    <div style="font-family:sans-serif;max-width:540px;color:#2C1A0E;">
      <h2 style="color:#3A2416;margin-bottom:4px;">rickysachs.com</h2>
      <p style="color:#888;font-size:13px;margin-top:0;">Tagesbericht - ${today} (Zahlen vom Vortag)</p>
      <hr style="border:none;border-top:1px solid #E0D8CE;margin:16px 0;">
      <table style="width:100%;font-size:14px;border-collapse:collapse;">
        <tr><td style="padding:6px 0;color:#666;">Website-Status</td><td style="padding:6px 0;font-weight:bold;">${uptimeStatus}</td></tr>
        <tr><td style="padding:6px 0;color:#666;">Booking-Anfragen</td><td style="padding:6px 0;">${show(n('bookings'))}</td></tr>
        <tr><td style="padding:6px 0;color:#666;">Newsletter-Signups</td><td style="padding:6px 0;">${show(n('newsletters'))}</td></tr>
        <tr><td style="padding:6px 0;color:#666;">Sicherheits-Events</td><td style="padding:6px 0;">${statusLine}</td></tr>
      </table>
      ${eventLines ? `<ul style="margin-top:12px;font-size:13px;color:#555;">${eventLines}</ul>` : ''}
      <hr style="border:none;border-top:1px solid #E0D8CE;margin:16px 0;">
      <p style="font-size:11px;color:#aaa;">Automatischer Bericht - rickysachs.com (Cloudflare Worker)</p>
    </div>
  `;

  await sendMail(env, {
    from: 'Monitoring <onboarding@resend.dev>',
    to: ['erik.sachs@hotmail.com'],
    subject: `rickysachs.com - Tagesbericht ${today}`,
    html,
  });
}

// ---------- Hilfsfunktionen ----------

function cors() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

/** HTML-Zeichen entschärfen und kürzen (gegen XSS in E-Mails/CRM) */
function sanitize(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.replace(/</g, '&lt;').replace(/>/g, '&gt;').slice(0, maxLen).trim();
}

// Rate-Limit im Speicher der jeweiligen Worker-Instanz (wie vorher bei Vercel: einfach, nicht global)
const hits = new Map();
function isRateLimited(key, maxHits, windowMs) {
  const now = Date.now();
  const entry = hits.get(key) || { hits: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) { entry.hits = 0; entry.resetAt = now + windowMs; }
  entry.hits++;
  hits.set(key, entry);
  if (hits.size > 5000) for (const [k, v] of hits) if (now > v.resetAt) hits.delete(k);
  return entry.hits > maxHits;
}

async function verifyTurnstile(token, ip, env) {
  if (!token) return false;
  if (!env.TURNSTILE_SECRET) return true; // Prüfung übersprungen, solange kein Secret gesetzt ist
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
  });
  return (await res.json()).success === true;
}

async function sendMail(env, payload) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

/** Tageszähler (nur Anzahl, keine personenbezogenen Daten) */
async function count(env, key) {
  if (!env.STATS) return;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const stats = (await env.STATS.get(day, 'json')) || {};
    stats[key] = (stats[key] || 0) + 1;
    await env.STATS.put(day, JSON.stringify(stats), { expirationTtl: 60 * 60 * 24 * 14 });
  } catch (e) {
    console.error('[stats]', e.message);
  }
}

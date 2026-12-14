# rickysachs.com

Statische Website für Ricky Sachs, gehostet auf **GitHub Pages** (Branch `master`, Root). Domain: `rickysachs.com` (siehe `CNAME`). Jeder Push auf `master` ist nach ca. 1 Minute live.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `index.html` | Startseite Deutsch (eigenes Inline-CSS) |
| `en/`, `fr/`, `es/` | Startseite + Datenschutz in EN/FR/ES (Startseiten teilen sich `home-i18n.css`) |
| `booking.html`, `check.html`, `links.html`, `listen.html`, `epk.html` | weitere Seiten (`epk.css`/`epk.js` gehören zum EPK) |
| `datenschutz.html`, `*/privacy.html` | Datenschutz, Styles in `legal.css` |
| `design.css`, `design.js` | gemeinsames Design, lokale Schriften (`@font-face`), Drittanbieter erst nach Interaktion |
| `cookie-consent.js` | Cookie-Banner, Google Analytics erst nach Einwilligung |
| `google-rating.js` | Google-Bewertung (Wert und Anzahl nur hier ändern) |
| `worker/` | Cloudflare Worker: Formulare, Newsletter, Tagesbericht |
| `img/`, `files/`, `fonts/`, `vendor/` | Bilder, Downloads, Schriften, GSAP |
| `sitemap.xml`, `llms.txt`, `robots.txt` | SEO |

Änderungen an der Startseite EN/FR/ES: CSS einmal in `home-i18n.css`, Texte/JS in den drei `index.html` jeweils einzeln.

## Backend (Cloudflare Worker)

`worker/src/index.js`, URL: `https://rickysachs-api.rickysachs.workers.dev`

- `POST /api/webhook`: Booking-Formular → HubSpot
- `POST /api/booking`: EPK/Venue-Formular → E-Mail (Resend)
- `POST /api/newsletter`: Newsletter → MailerLite
- `GET /api/health`: Statusprüfung
- Cron 07:00 UTC: Tagesbericht per E-Mail

Deploy: `cd worker && npx wrangler deploy`. Secrets setzen mit `npx wrangler secret put NAME` (`HUBSPOT_TOKEN`, `RESEND_API_KEY`, `MAILERLITE_TOKEN`, `TURNSTILE_SECRET`, optional `UPTIMEROBOT_API_KEY`). Live-Logs: `npx wrangler tail`.

## Inhalte pflegen

- **Shows:** Abschnitt `<!-- SHOWS -->` in `index.html` (und `en/`, `fr/`, `es/`).
- **Google-Bewertung:** `google-rating.js`.
- **Neue Seite:** in `sitemap.xml` eintragen.
- **Lokal ansehen:** `python3 -m http.server` im Projektordner (Pfade beginnen mit `/`).

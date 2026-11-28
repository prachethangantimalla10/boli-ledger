# Administrator Setup Guide — Boli Ledger

All provider keys and secrets are read **strictly from server-side environment variables** (or `.env` on the server). Never place credentials or tokens in `src/public/*` browser code.

## 1. Environment Variables

Copy `.env.example` to `.env` in the project root:

```bash
cp .env.example .env
```

### Server & Database
- `PORT` (default `3080`)
- `HOST` (default `127.0.0.1`)
- `DATABASE_PATH` (default `./data/boli-ledger.sqlite`) — SQLite file created automatically on startup.

### Telephony Provider (Exotel)
To enable Real Phone Mode:
1. Provision an Exotel account, complete Indian telecom KYC/compliance approval, and purchase/assign a virtual phone number.
2. Set these server environment variables:
   - `EXOTEL_ACCOUNT_SID`
   - `EXOTEL_API_KEY`
   - `EXOTEL_API_TOKEN`
   - `EXOTEL_SUBDOMAIN` (usually `api.exotel.com` or `api.in.exotel.com`)
   - `EXOTEL_PHONE_NUMBER` (the exact assigned number, e.g. `+9180XXXXXXXX`)
   - `EXOTEL_WEBHOOK_SECRET` (optional shared header secret checked on `/api/telephony/exotel/*`)
3. Deploy Boli Ledger behind an HTTPS URL (e.g. `https://your-domain.example`).
4. In your Exotel App Builder / Call Flow for the assigned number, point **Passthru / Connect / Gather** to:
   - Inbound URL: `POST https://your-domain.example/api/telephony/exotel/inbound?vendorId=asha-tea`
   - Step URL: `POST https://your-domain.example/api/telephony/exotel/step`

### Speech & Voice Agent Provider (Sarvam AI)
1. Create a Sarvam AI API subscription and obtain your server API key.
2. Set `SARVAM_API_KEY` in `.env` (and optionally `SARVAM_API_BASE_URL`, default `https://api.sarvam.ai`).
3. Once configured, the server exposes Sarvam-supported Indian languages (`en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `mr-IN`, `bn-IN`, `kn-IN`, `gu-IN`) and routes TTS requests via `/api/speech/tts` without exposing the key to browsers.

### Outbound Reminders (Optional)
- By default (`OUTBOUND_REMINDER_PROVIDER` unset), reminders are displayed on the website and read aloud during inbound calls.
- Do not promise automated outbound reminder calls/SMS unless an outbound telephony/SMS notification worker is configured.

## 2. Deployment Notes
Boli Ledger runs as a standard Node.js HTTP server (`node src/server.js`) with a persistent SQLite database file. It can be deployed on any Node 22+ host (Render, Railway, Fly.io, Cloud Run with persistent volume or mounted DB, or a VPS with systemd + Caddy/Nginx TLS).

## 3. Local Language & Audio Testing Checklist
Before enabling a language for vendors in production:
- Test with real local speakers, regional accents, and Hinglish/code-switched phrases.
- Test with telephone-quality audio (8kHz/16kHz) and background market noise.
- Confirm that unclear or similar-sounding amounts (`15` vs `50`, `13` vs `30`) prompt for keypad confirmation rather than guessing.

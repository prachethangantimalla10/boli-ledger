# Boli Ledger

A calm, voice-first ledger and business helper for street vendors, market sellers, and small shopkeepers in India.

Boli Ledger lets a vendor record daily sales, expenses, stock, customer udhaar, and reminders by speaking during a short phone call—without typing or navigating complex accounting screens.

## Two Honest Ways to Try It

1. **Browser Demo Mode (No credentials required)**
   - Works out of the box using a local SQLite database (`node:sqlite`) and sample shop data.
   - Displays an explicit **"Demo mode — not connected to a phone number"** label.
   - Provides a large **Start demo call** button, microphone permission handling, spoken prompts (Web Speech API), live transcript, and an on-screen DTMF keypad.
   - If microphone permission is denied or unavailable, every call step remains fully testable via the on-screen keypad, typed speech input, and sample phrase chips.

2. **Real Phone Mode (Exotel + Sarvam AI)**
   - When server-side credentials and an assigned number are configured, inbound phone calls to Exotel are routed through `/api/telephony/exotel/inbound` and `/api/telephony/exotel/step` into the exact same 7-step conversation engine and SQLite database shown on the website.
   - Keypad-phone users in production dial the assigned phone number directly—no Android app install required.
   - **Never invents or displays a working phone number before one is provisioned.**

## Quick Start

Requires **Node.js 22+** (tested on Node v26.13.1 with zero external npm runtime dependencies).

```bash
cd boli-ledger
npm start
```

Open `http://127.0.0.1:3080` in your browser.

## Run Automated Tests

```bash
npm test
```

Test results are written to `tests/last-results.json` and displayed live in the **Test Checklist** tab on the website.

## Important Disclosures & Limitations

- **Not payment-verified:** Cash and UPI totals sum only vendor-recorded entries. Boli Ledger does not connect to bank accounts, UPI apps, or payment gateways, and never moves or verifies money.
- **No profit guesswork:** Boli Ledger never labels `sales - expenses` as "profit". Estimated gross profit is shown **only** when item unit cost (`unit_cost`) is known and is explicitly labeled an **Estimate**.
- **Privacy by default:** Call audio is not recorded or retained by default. Listening is active only during an active call and stops immediately when the call ends.
- **Language & provider reality:** Only languages supported by the active speech/voice service are offered. Public phone numbers, call rates, KYC/account approval, and accent/code-switching accuracy depend on your selected providers (Exotel, Sarvam AI) and local speaker testing.

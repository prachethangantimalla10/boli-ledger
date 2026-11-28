const fs = require('node:fs');
const path = require('node:path');

/**
 * Load key=value pairs from a local .env file without overriding existing process.env values.
 * Keys remain strictly server-side.
 */
function loadEnvFile(envFilePath) {
  if (!fs.existsSync(envFilePath)) return;
  const raw = fs.readFileSync(envFilePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function getServerEnv(rootDir = process.cwd()) {
  loadEnvFile(path.join(rootDir, '.env'));

  return {
    port: Number(process.env.PORT || 3080),
    host: process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1'),
    databasePath: process.env.DATABASE_PATH || path.join(rootDir, 'data', 'boli-ledger.sqlite'),
    exotel: {
      accountSid: (process.env.EXOTEL_ACCOUNT_SID || '').trim(),
      apiKey: (process.env.EXOTEL_API_KEY || '').trim(),
      apiToken: (process.env.EXOTEL_API_TOKEN || '').trim(),
      subdomain: (process.env.EXOTEL_SUBDOMAIN || 'api.exotel.com').trim(),
      phoneNumber: (process.env.EXOTEL_PHONE_NUMBER || '').trim(),
      webhookSecret: (process.env.EXOTEL_WEBHOOK_SECRET || '').trim(),
    },
    sarvam: {
      apiKey: (process.env.SARVAM_API_KEY || '').trim(),
      baseUrl: (process.env.SARVAM_API_BASE_URL || 'https://api.sarvam.ai').trim(),
    },
    outboundReminderProvider: (process.env.OUTBOUND_REMINDER_PROVIDER || '').trim(),
  };
}

/**
 * Returns non-secret status for the website and administrator setup UI.
 * Never returns API keys, tokens, or webhook secrets.
 */
function getPublicConnectionStatus(env) {
  const missingExotel = [];
  if (!env.exotel.accountSid) missingExotel.push('EXOTEL_ACCOUNT_SID');
  if (!env.exotel.apiKey) missingExotel.push('EXOTEL_API_KEY');
  if (!env.exotel.apiToken) missingExotel.push('EXOTEL_API_TOKEN');
  if (!env.exotel.phoneNumber) missingExotel.push('EXOTEL_PHONE_NUMBER');

  const missingSarvam = [];
  if (!env.sarvam.apiKey) missingSarvam.push('SARVAM_API_KEY');

  const telephonyReady = missingExotel.length === 0;
  const speechReady = missingSarvam.length === 0;
  const realPhoneReady = telephonyReady && Boolean(env.exotel.phoneNumber);

  return {
    mode: realPhoneReady ? 'real_phone_ready' : 'demo_only',
    realPhoneReady,
    // Never invent or display a fake number when unprovisioned.
    assignedPhoneNumber: realPhoneReady ? env.exotel.phoneNumber : null,
    telephony: {
      provider: 'Exotel',
      configured: telephonyReady,
      missingEnvVars: missingExotel,
      webhookPath: '/api/telephony/exotel/inbound',
    },
    speech: {
      provider: speechReady ? 'Sarvam AI' : 'Browser Web Speech API (Demo)',
      sarvamConfigured: speechReady,
      missingEnvVars: missingSarvam,
    },
    outboundReminders: {
      configured: Boolean(env.outboundReminderProvider),
      provider: env.outboundReminderProvider || null,
      note: env.outboundReminderProvider
        ? `Outbound reminders configured via ${env.outboundReminderProvider}.`
        : 'Reminders appear on this website and during calls. Outbound phone-call or SMS reminders require an outbound notification service.',
    },
    database: {
      engine: 'SQLite (persistent local database)',
      configured: true,
    },
    setupNotes: [
      'A keypad-phone user in production dials the assigned Boli Ledger number; they do not need to install an Android app.',
      'Public phone numbers, call rates, KYC/account approval, and local language accuracy depend on your selected providers and local testing.',
    ],
  };
}

module.exports = {
  loadEnvFile,
  getServerEnv,
  getPublicConnectionStatus,
};

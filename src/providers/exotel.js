/**
 * Exotel telephony webhook adapter.
 * Routes inbound real phone calls into the shared ConversationEngine and emits ExoML XML.
 * Credentials are read strictly from server environment variables.
 */

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildGatherXml({ promptText, actionUrl, language = 'en-IN', finishOnKey = '#', numDigits = 8, timeout = 8 }) {
  const voiceLang = language;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather action="${escapeXml(actionUrl)}" method="POST" numDigits="${numDigits}" finishOnKey="${escapeXml(finishOnKey)}" timeout="${timeout}" input="dtmf speech" language="${escapeXml(voiceLang)}">
    <Say language="${escapeXml(voiceLang)}">${escapeXml(promptText)}</Say>
  </Gather>
  <Say language="${escapeXml(voiceLang)}">We did not hear a response. Please say that again or press a key.</Say>
  <Redirect method="POST">${escapeXml(actionUrl)}</Redirect>
</Response>`;
}

function buildHangupXml({ promptText, language = 'en-IN' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say language="${escapeXml(language)}">${escapeXml(promptText)}</Say>
  <Hangup/>
</Response>`;
}

function verifyExotelRequest(reqHeaders, env) {
  if (!env.exotel.webhookSecret) return true;
  const provided = reqHeaders['x-boli-webhook-secret'] || reqHeaders['x-exotel-signature'] || '';
  return provided === env.exotel.webhookSecret;
}

module.exports = {
  buildGatherXml,
  buildHangupXml,
  verifyExotelRequest,
};

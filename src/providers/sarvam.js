const { LANGUAGE_CATALOG } = require('../voice/languages');

/**
 * Server-side Sarvam AI speech adapter.
 * Reads SARVAM_API_KEY strictly from server env; never exposed to browser code.
 */
class SarvamProvider {
  constructor(sarvamEnv) {
    this.apiKey = sarvamEnv?.apiKey || '';
    this.baseUrl = (sarvamEnv?.baseUrl || 'https://api.sarvam.ai').replace(/\/+$/, '');
  }

  isConfigured() {
    return Boolean(this.apiKey);
  }

  getSupportedLanguages() {
    return LANGUAGE_CATALOG.filter((l) => l.sarvamSupported);
  }

  async synthesizeSpeech({ text, language = 'hi-IN', pace = 1.0 }) {
    if (!this.isConfigured()) {
      return { ok: false, reason: 'SARVAM_API_KEY not configured on server.' };
    }

    try {
      const response = await fetch(`${this.baseUrl}/text-to-speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': this.apiKey,
        },
        body: JSON.stringify({
          inputs: [String(text || '').slice(0, 480)],
          target_language_code: language,
          speaker: 'anushka',
          pace,
          model: 'bulbul:v2',
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        return { ok: false, reason: `Sarvam TTS error (${response.status}): ${errText}` };
      }

      const data = await response.json();
      const audioBase64 = Array.isArray(data.audios) ? data.audios[0] : null;
      if (!audioBase64) {
        return { ok: false, reason: 'Sarvam TTS returned empty audio.' };
      }
      return { ok: true, audioBase64, mimeType: 'audio/wav' };
    } catch (err) {
      return { ok: false, reason: `Sarvam TTS request failed: ${err.message}` };
    }
  }
}

module.exports = {
  SarvamProvider,
};

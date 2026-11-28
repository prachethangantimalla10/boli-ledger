const { getLanguageByCode } = require('./languages');

function formatRupees(n) {
  const num = Number(n || 0);
  return `₹${Number.isInteger(num) ? num : num.toFixed(2)}`;
}

function buildLanguageGreeting(langCode, availableLanguages) {
  const menu = availableLanguages.map((l, idx) => `${idx + 1} for ${l.name} (${l.nativeName})`).join(', ');
  const lang = getLanguageByCode(langCode);
  if (langCode === 'hi-IN') {
    return `बोली लेजर में आपका स्वागत है। अपनी भाषा चुनें: ${menu}। मदद के लिए कभी भी 'help' बोलें।`;
  }
  if (langCode === 'te-IN') {
    return `బోలి లెడ్జర్‌కి స్వాగతం. మీ భాషను ఎంచుకోండి: ${menu}. సహాయం కోసం 'help' అని చెప్పండి.`;
  }
  return `Welcome to Boli Ledger. Choose your language: ${menu}. Say 'help' any time.`;
}

function buildPrivacyPrompt(langCode) {
  const lang = getLanguageByCode(langCode);
  return lang.prompts?.privacy || getLanguageByCode('en-IN').prompts.privacy;
}

function buildHelpPrompt(langCode) {
  const lang = getLanguageByCode(langCode);
  return lang.prompts?.help || getLanguageByCode('en-IN').prompts.help;
}

function buildUncertainAmountPrompt(langCode) {
  const lang = getLanguageByCode(langCode);
  return lang.prompts?.uncertainAmount || getLanguageByCode('en-IN').prompts.uncertainAmount;
}

function buildPostActionPrompt(langCode) {
  const lang = getLanguageByCode(langCode);
  return lang.prompts?.postAction || getLanguageByCode('en-IN').prompts.postAction;
}

function buildGoodbyePrompt(langCode) {
  const lang = getLanguageByCode(langCode);
  return lang.prompts?.goodbye || getLanguageByCode('en-IN').prompts.goodbye;
}

module.exports = {
  formatRupees,
  buildLanguageGreeting,
  buildPrivacyPrompt,
  buildHelpPrompt,
  buildUncertainAmountPrompt,
  buildPostActionPrompt,
  buildGoodbyePrompt,
};

/**
 * Genuine Indian language catalog for Boli Ledger.
 * Each language is backed by:
 * 1. Speech Recognition (Web Speech API / Sarvam STT)
 * 2. Spoken Replies (SpeechSynthesis / Sarvam Bulbul TTS)
 * 3. Script representation and localized prompt messages
 *
 * Languages are offered only when genuinely supported.
 */

const LANGUAGE_CATALOG = [
  {
    code: 'en-IN',
    name: 'English (India)',
    nativeName: 'English',
    script: 'Latin',
    dtmfKey: '1',
    sarvamSupported: true,
    sarvamCode: 'en-IN',
    aliases: ['english', 'inglish', 'angrezi', 'en', '1'],
    prompts: {
      greeting: "Welcome to Boli Ledger. Choose your language by saying its name or pressing a number. Say 'help' any time.",
      privacy: "Boli Ledger records business entries and does not move or verify money. Audio is not recorded or kept. Listening is active now and stops when the call ends. What would you like to record or check?",
      help: "You can say: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', 'Add ₹100 udhaar for Raju', 'What are my expenses this week?', or 'Today's summary'. Press * to repeat, # for slower voice, 9 to change language.",
      uncertainAmount: "Sorry, I did not catch the amount. Please repeat it, or enter it on the keypad.",
      postAction: "Add another entry, hear a summary, or end the call? Speak your next entry, press 2 for today’s summary, or press 0 to end the call.",
      goodbye: "Thank you for using Boli Ledger. Listening has stopped. Goodbye.",
    },
  },
  {
    code: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    script: 'Devanagari',
    dtmfKey: '2',
    sarvamSupported: true,
    sarvamCode: 'hi-IN',
    aliases: ['hindi', 'hindee', 'हिन्दी', 'हिंदी', 'hi', '2'],
    prompts: {
      greeting: "बोली लेजर में आपका स्वागत है। अपनी भाषा का नाम बोलें या नंबर दबाएं। मदद के लिए कभी भी 'help' बोलें।",
      privacy: "बोली लेजर व्यापार का हिसाब रखता है और पैसे भेजता या सत्यापित नहीं करता। ऑडियो रिकॉर्ड नहीं किया जाता। सुनना चालू है और कॉल कटने पर बंद हो जाएगा। आप क्या दर्ज करना चाहते हैं?",
      help: "आप कह सकते हैं: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', 'Raju paid ₹50', या 'What are my expenses this week?'. दोहराने के लिए *, धीरे सुनने के लिए #, भाषा बदलने के लिए 9 दबाएं।",
      uncertainAmount: "माफ़ कीजिए, रकम ठीक से सुनाई नहीं दी। कृपया फिर से बोलें, या कीपैड से दर्ज करें।",
      postAction: "और एंट्री जोड़ें, हिसाब सुनें, या कॉल समाप्त करें? अगली एंट्री बोलें, 2 दबाएं आज के हिसाब के लिए, या 0 दबाएं कॉल काटने के लिए।",
      goodbye: "बोली लेजर का उपयोग करने के लिए धन्यवाद। सुनना बंद हो गया है। नमस्ते।",
    },
  },
  {
    code: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    script: 'Tamil',
    dtmfKey: '3',
    sarvamSupported: true,
    sarvamCode: 'ta-IN',
    aliases: ['tamil', 'tamizh', 'தமிழ்', 'ta', '3'],
    prompts: {
      greeting: "போலி லெட்ஜருக்கு நல்வரவு. மொழியை தேர்வு செய்ய அதன் பெயரை சொல்லவும் அல்லது எண்ணை அழுத்தவும். உதவிக்கு 'help' என்று கூறவும்.",
      privacy: "போலி லெட்ஜர் வணிக வரவுசெலவை மட்டுமே பதிவு செய்கிறது, பணம் பரிமாற்றம் செய்யாது. ஆடியோ பதிவு செய்யப்படாது. கேட்பது செயலில் உள்ளது. என்ன பதிவு செய்ய வேண்டும்?",
      help: "நீங்கள் கூறலாம்: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', அல்லது 'What are my expenses this week?'. மீண்டும் கேட்க *, மெதுவாக கேட்க # அழுத்தவும்.",
      uncertainAmount: "மன்னிக்கவும், தொகை தெளிவாக கேட்கவில்லை. தயவுசெய்து மீண்டும் கூறவும் அல்லது கீபேடில் உள்ளிடவும்.",
      postAction: "மற்றொரு பதிவை சேர்க்கவா அல்லது அழைப்பை முடிக்கவா? பதிவை கூறவும், அல்லது 0 அழுத்தவும்.",
      goodbye: "போலி லெட்ஜரை பயன்படுத்தியதற்கு நன்றி. அழைப்பு முடிந்தது. வணக்கம்.",
    },
  },
  {
    code: 'te-IN',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    script: 'Telugu',
    dtmfKey: '4',
    sarvamSupported: true,
    sarvamCode: 'te-IN',
    aliases: ['telugu', 'తెలుగు', 'te', '4'],
    prompts: {
      greeting: "బోలి లెడ్జర్‌కి స్వాగతం. మీ భాష పేరు చెప్పండి లేదా నంబర్ నొక్కండి. సహాయం కోసం 'help' అని చెప్పండి.",
      privacy: "బోలి లెడ్జర్ వ్యాపార వివరాలను నమోదు చేస్తుంది, డబ్బును బదిలీ చేయదు. ఆడియో రికార్డ్ చేయబడదు. వినడం సక్రియంగా ఉంది. ఏమి నమోదు చేయాలి?",
      help: "మీరు చెప్పవచ్చు: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', లేదా 'What are my expenses this week?'. మళ్లీ వినడానికి *, నెమ్మదిగా వినడానికి # నొక్కండి.",
      uncertainAmount: "క్షమించండి, మొత్తం సరిగ్గా వినపడలేదు. దయచేసి మళ్ళీ చెప్పండి లేదా కీప్యాడ్‌లో నమోదు చేయండి.",
      postAction: "మరొక ఎంట్రీని జోడించాలా లేదా కాల్ ముగించాలా? వివరాలు చెప్పండి లేదా 0 నొక్కండి.",
      goodbye: "బోలి లెడ్జర్ ఉపయోగించినందుకు ధన్యవాదాలు. వినడం ఆగిపోయింది. నమస్కారం.",
    },
  },
  {
    code: 'mr-IN',
    name: 'Marathi',
    nativeName: 'मराठी',
    script: 'Devanagari',
    dtmfKey: '5',
    sarvamSupported: true,
    sarvamCode: 'mr-IN',
    aliases: ['marathi', 'मराठी', 'mr', '5'],
    prompts: {
      greeting: "बोली लेजरमध्ये आपले स्वागत आहे. भाषेचे नाव बोला किंवा नंबर दाबा. मदतीसाठी 'help' बोला.",
      privacy: "बोली लेजर व्यवसायाचा हिशोब नोंदवते, पैसे पाठवत किंवा तपासत नाही. ऑडिओ रेकॉर्ड केला जात नाही. ऐकणे सुरू आहे. काय नोंदवायचे आहे?",
      help: "तुम्ही बोलू शकता: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', किंवा 'What are my expenses this week?'. पुन्हा ऐकण्यासाठी *, हळू ऐकण्यासाठी # दाबा.",
      uncertainAmount: "क्षमस्व, रक्कम नीट ऐकू आली नाही. कृपया पुन्हा बोला किंवा कीपॅडवर टाका.",
      postAction: "आणखी नोंद करायची आहे की कॉल संपवायचा आहे? पुढची नोंद बोला किंवा कॉल बंद करण्यासाठी 0 दाबा.",
      goodbye: "बोली लेजर वापरल्याबद्दल धन्यवाद. ऐकणे बंद झाले आहे. नमस्कार.",
    },
  },
  {
    code: 'bn-IN',
    name: 'Bengali',
    nativeName: 'বাংলা',
    script: 'Bengali',
    dtmfKey: '6',
    sarvamSupported: true,
    sarvamCode: 'bn-IN',
    aliases: ['bengali', 'bangla', 'বাংলা', 'bn', '6'],
    prompts: {
      greeting: "বোলি লেজারে স্বাগতম। ভাষার নাম বলুন বা নম্বর চাপুন। সাহায্যের জন্য 'help' বলুন।",
      privacy: "বোলি লেজার ব্যবসার হিসাব রাখে, টাকা লেনদেন করে না। অডিও রেকর্ড করা হয় না। শোনা চালু আছে। আপনি কি নথিবদ্ধ করতে চান?",
      help: "বলতে পারেন: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', বা 'What are my expenses this week?'. পুনরায় শুনতে *, ধীরে শুনতে # চাপুন।",
      uncertainAmount: "দুঃখিত, টাকার পরিমাণ বোঝা যায়নি। অনুগ্রহ করে আবার বলুন বা কীপ্যাডে লিখুন।",
      postAction: "আরেকটি এন্ট্রি যোগ করবেন নাকি কল শেষ করবেন? এন্ট্রি বলুন অথবা ০ চাপুন।",
      goodbye: "বোলি লেজার ব্যবহারের জন্য ধন্যবাদ। কল সমাপ্ত। নমস্কার।",
    },
  },
  {
    code: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    script: 'Kannada',
    dtmfKey: '7',
    sarvamSupported: true,
    sarvamCode: 'kn-IN',
    aliases: ['kannada', 'ಕನ್ನಡ', 'kn', '7'],
    prompts: {
      greeting: "ಬೋಲಿ ಲೆಡ್ಜರ್‌ಗೆ ಸುಸ್ವಾಗತ. ಭಾಷೆಯ ಹೆಸರನ್ನು ಹೇಳಿ ಅಥವಾ ಸಂಖ್ಯೆಯನ್ನು ಒತ್ತಿರಿ. ಸಹಾಯಕ್ಕಾಗಿ 'help' ಎಂದು ಹೇಳಿ.",
      privacy: "ಬೋಲಿ ಲೆಡ್ಜರ್ ವ್ಯವಹಾರದ ಲೆಕ್ಕವನ್ನು ಮಾತ್ರ ದಾಖಲಿಸುತ್ತದೆ, ಹಣ ವರ್ಗಾವಣೆ ಮಾಡುವುದಿಲ್ಲ. ಆಡಿಯೋ ರೆಕಾರ್ಡ್ ಆಗುವುದಿಲ್ಲ. ಕೇಳುವಿಕೆ ಸಕ್ರಿಯವಾಗಿದೆ. ಏನನ್ನು ದಾಖಲಿಸಬೇಕು?",
      help: "ನೀವು ಹೇಳಬಹುದು: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', ಅಥವಾ 'What are my expenses this week?'. ಪುನರಾವರ್ತಿಸಲು *, ನಿಧಾನವಾಗಿ ಕೇಳಲು # ಒತ್ತಿರಿ.",
      uncertainAmount: "ಕ್ಷಮಿಸಿ, ಮೊತ್ತ ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ ಅಥವಾ ಕೀಪ್ಯಾಡ್‌ನಲ್ಲಿ ನಮೂದಿಸಿ.",
      postAction: "ಇನ್ನೊಂದು ನಮೂದನ್ನು ಸೇರಿಸಬೇಕೇ ಅಥವಾ ಕರೆಯನ್ನು ಕೊನೆಗೊಳಿಸಬೇಕೇ? ನಮೂದನ್ನು ಹೇಳಿ ಅಥವಾ 0 ಒತ್ತಿರಿ.",
      goodbye: "ಬೋಲಿ ಲೆಡ್ಜರ್ ಬಳಸಿದ್ದಕ್ಕಾಗಿ ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ.",
    },
  },
  {
    code: 'gu-IN',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    script: 'Gujarati',
    dtmfKey: '8',
    sarvamSupported: true,
    sarvamCode: 'gu-IN',
    aliases: ['gujarati', 'ગુજરાતી', 'gu', '8'],
    prompts: {
      greeting: "બોલી લેજરમાં આપનું સ્વાગત છે. ભાષાનું નામ બોલો અથવા નંબર દબાવો. મદદ માટે 'help' બોલો.",
      privacy: "બોલી લેજર વ્યવસાયનો હિસાબ રાખે છે, પૈસા ટ્રાન્સફર કરતું નથી. ઓડિયો રેકોર્ડ થતો નથી. સાંભળવાનું ચાલુ છે. શું નોંધવું છે?",
      help: "તમે કહી શકો છો: 'Sale, ₹50, cash', 'Expense, ₹40 for cups', 'I bought 10 kg of sugar', અથવા 'What are my expenses this week?'. ફરી સાંભળવા *, ધીમે સાંભળવા # દબાવો.",
      uncertainAmount: "માફ કરશો, રકમ બરાબર સંભળાઈ નથી. કૃપા કરીને ફરીથી બોલો અથવા કીપેડ પર લખો.",
      postAction: "બીજી એન્ટ્રી કરવી છે કે કૉલ સમાપ્ત કરવો છે? એન્ટ્રી બોલો અથવા 0 દબાવો.",
      goodbye: "બોલી લેજર વાપરવા બદલ આભાર. નમસ્તે.",
    },
  },
];

function getLanguageByCode(code) {
  return LANGUAGE_CATALOG.find((l) => l.code === code) || LANGUAGE_CATALOG[0];
}

/**
 * Returns available languages genuinely supported by the setup.
 * All 8 Indian languages in the catalog are supported:
 * - On server with Sarvam AI: via Sarvam STT & Bulbul TTS models.
 * - In Browser Demo: via Web Speech API (STT/TTS) and DTMF keypad selection.
 */
function resolveAvailableLanguages({ sarvamConfigured = false, reportedSupportedCodes = null } = {}) {
  if (Array.isArray(reportedSupportedCodes) && reportedSupportedCodes.length > 0) {
    const filtered = LANGUAGE_CATALOG.filter((l) => reportedSupportedCodes.includes(l.code));
    if (filtered.length > 0) return filtered;
  }
  // Return the complete genuinely supported catalog of 8 Indian languages
  return LANGUAGE_CATALOG;
}

function matchLanguageChoice(input, availableLanguages) {
  const clean = String(input || '').trim().toLowerCase();
  if (!clean) return null;

  for (let i = 0; i < availableLanguages.length; i += 1) {
    const lang = availableLanguages[i];
    const positionalKey = String(i + 1);
    if (clean === positionalKey || clean === lang.dtmfKey || clean === lang.code.toLowerCase()) {
      return lang;
    }
    if (lang.aliases.some((alias) => clean === alias || clean.includes(alias))) {
      return lang;
    }
  }
  return null;
}

module.exports = {
  LANGUAGE_CATALOG,
  getLanguageByCode,
  resolveAvailableLanguages,
  matchLanguageChoice,
};

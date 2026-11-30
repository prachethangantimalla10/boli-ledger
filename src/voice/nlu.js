const WORD_NUMBERS = {
  zero: 0,
  one: 1,
  ek: 1,
  a: 1,
  an: 1,
  two: 2,
  do: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  che: 6,
  chhe: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  pandra: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  bees: 20,
  thirty: 30,
  tees: 30,
  forty: 40,
  chalis: 40,
  fifty: 50,
  pachaas: 50,
  pachas: 50,
  sixty: 60,
  saath: 60,
  seventy: 70,
  sattar: 70,
  eighty: 80,
  assi: 80,
  ninety: 90,
  nabbe: 90,
  hundred: 100,
  sau: 100,
  two_hundred: 200,
  five_hundred: 500,

  // Telugu numbers (Latin & Telugu script)
  okati: 1,
  oka: 1,
  'ఒకటి': 1,
  'ఒక': 1,
  rendu: 2,
  'రెండు': 2,
  moodu: 3,
  'మూడు': 3,
  naalugu: 4,
  nalugu: 4,
  'నాలుగు': 4,
  aidu: 5,
  eidu: 5,
  'ఐదు': 5,
  aaru: 6,
  'ఆరు': 6,
  yedu: 7,
  edu: 7,
  'ఏడు': 7,
  enimidi: 8,
  'ఎనిమిది': 8,
  tommidi: 9,
  'తొమ్మిది': 9,
  padi: 10,
  'పది': 10,
  iravai: 20,
  'ఇరవై': 20,
  muppai: 30,
  'ముప్పై': 30,
  nalabai: 40,
  nalabhai: 40,
  'నలభై': 40,
  yaabhai: 50,
  yabhai: 50,
  yabai: 50,
  'యాభై': 50,
  aravai: 60,
  'అరవై': 60,
  debbai: 70,
  'డెబ్బై': 70,
  enabhai: 80,
  'ఎనభై': 80,
  tombhai: 90,
  thombhai: 90,
  'తొంభై': 90,
  vanda: 100,
  nooru: 100,
  'వంద': 100,
};

const { extractQuantityAndUnit, normalizeUnit } = require('./units');
const CONFUSABLE_PAIRS = [
  [13, 30],
  [14, 40],
  [15, 50],
  [16, 60],
  [17, 70],
  [18, 80],
  [19, 90],
];

function replaceNumberWords(text) {
  let out = ` ${String(text || '').toLowerCase()} `;
  // Handle "two hundred", "five hundred", Telugu "rendu vandalu", etc.
  out = out.replace(/\b(one|ek|two|do|three|teen|four|char|five|paanch|six|seven|eight|nine|oka|okati|rendu|moodu|naalugu|aidu)\s+(hundred|sau|vanda|vandalu)\b/g, (_, n, h) => {
    const base = WORD_NUMBERS[n];
    return base ? ` ${base * 100} ` : ` ${n} ${h} `;
  });
  for (const [word, num] of Object.entries(WORD_NUMBERS)) {
    if (word === 'a' || word === 'an') continue; // avoid replacing articles globally
    if (/^[a-z0-9_]+$/i.test(word)) {
      const re = new RegExp(`\\b${word}\\b`, 'gi');
      out = out.replace(re, String(num));
    } else {
      // Non-Latin scripts (Devanagari / Telugu)
      out = out.replaceAll(word, String(num));
    }
  }
  return out.trim();
}

function detectCommand(text) {
  const clean = String(text || '').trim().toLowerCase();
  if (!clean) return null;

  if (/^(repeat|say again|dobara|dobara bolo|malli|malli cheppu|malli cheppandi|\*)$/.test(clean) || /\b(repeat|say again|dobara|malli)\b/.test(clean) || clean.includes('మళ్లీ')) {
    return 'repeat';
  }
  if (/^(slower|slow down|speak slowly|dheere|dheere bolo|nemmadiga|nemmadiga cheppu|#)$/.test(clean) || /\b(slower|slowly|dheere|nemmadiga)\b/.test(clean) || clean.includes('నెమ్మదిగా')) {
    return 'slower';
  }
  if (/^(help|madad|sahayam|sahayam kavali|what can i say|8)$/.test(clean) || /\b(help|madad|sahayam)\b/.test(clean) || clean.includes('సహాయం')) {
    return 'help';
  }
  if (/^(change language|language|bhasha|bhasha badlo|bhasha marchu|bhasha marchandi|9)$/.test(clean) || /\b(change language|switch language|bhasha|bhasha marchu)\b/.test(clean) || clean.includes('భాష మార్చు')) {
    return 'change_language';
  }
  if (/\b(undo|undo last|undo last entry|pichla hatao|galti hatao|venakki|raddu cheyi)\b/.test(clean) || clean.includes('రద్దు చేయి')) {
    return 'undo';
  }
  if (/^(end call|hang up|hangup|bye|goodbye|finish|band karo|call cut|mugimpu|call mugimpu|chal)$/.test(clean) || /\b(end call|hang up|goodbye|band karo|mugimpu)\b/.test(clean) || clean.includes('పూర్తయింది')) {
    return 'end_call';
  }
  if (/^(cancel|stop|nevermind|ruko|chhodo|vaddu|aapu)$/.test(clean) || /\b(cancel|never mind|chhodo|vaddu)\b/.test(clean) || clean.includes('వద్దు')) {
    return 'cancel';
  }
  if (/^(save|confirm|yes|yeah|yep|haan|ha|theek hai|sahi hai|ok|okay|retry|sari|sare|avunu|sarainadi)$/.test(clean) || clean === 'సరే' || clean === 'అవును') {
    return clean === 'retry' ? 'retry' : 'confirm';
  }
  if (/^(change|edit|correct|wrong|no|nahi|nahin|badlo|kaadu|marchu|tappu)$/.test(clean) || clean === 'కాదు' || clean === 'మార్చు') {
    return 'change';
  }
  return null;
}

function extractPaymentType(text) {
  const clean = String(text || '').toLowerCase();
  if (/\b(upi|gpay|google pay|phonepe|paytm|bhim|qr|online)\b/.test(clean)) return 'upi';
  if (/\b(cash|nakad|naqad|nagadu|rupaye cash|roopayalu cash)\b/.test(clean) || clean.includes('నగదు')) return 'cash';
  if (/\b(card|other|bank|transfer|cheque)\b/.test(clean)) return 'other';
  return null;
}

function detectAmbiguousNumbers(text, confidence = 1) {
  const normalized = replaceNumberWords(text);
  // Explicit "15 or 50" / "₹15 or ₹50" / "15 ya 50" / "15 leda 50"
  const explicitOr = normalized.match(/(?:₹|rs\.?\s*)?(\d+)\s+(?:or|ya|leda)\s+(?:₹|rs\.?\s*)?(\d+)\b/i);
  if (explicitOr) {
    return [Number(explicitOr[1]), Number(explicitOr[2])];
  }

  // Borderline speech recognition confidence on confusable teen/ty amounts
  if (confidence >= 0.55 && confidence < 0.72) {
    const nums = [...normalized.matchAll(/(?:₹|rs\.?|rupees?|rupaye|roopayalu|roopayala)?\s*(\d+)/gi)].map((m) => Number(m[1]));
    for (const n of nums) {
      const pair = CONFUSABLE_PAIRS.find(([a, b]) => a === n || b === n);
      if (pair) return pair;
    }
  }
  return null;
}

function extractCurrencyAmount(rawText) {
  const normalized = replaceNumberWords(rawText);
  // Look for explicit currency indicators first: ₹50, Rs 50, 50 rupees, 50 roopayalu, for 30
  const currencyMatches = [
    ...normalized.matchAll(/(?:₹|rs\.?\s*)(\d+(?:\.\d+)?)/gi),
    ...normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:rupees?|rupaye|roopayalu|roopayala|రూపాయలు|రూపాయల|rs\.?)/gi),
    ...normalized.matchAll(/\b(?:for|of|amount|ki|ku|kosam)\s+(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)/gi),
  ];
  if (currencyMatches.length > 0) {
    return Number(currencyMatches[0][1]);
  }
  return null;
}

function cleanItemPhrase(phrase) {
  return String(phrase || '')
    .replace(/(?:₹|rs\.?)\s*\d+(?:\.\d+)?/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:rupees?|rupaye|roopayalu|roopayala|రూపాయలు|రూపాయల|rs\.?)\b/gi, ' ')
    .replace(/[₹$€£]/g, ' ')
    .replace(/\b(?:rs|inr)\b/gi, ' ')
    .replace(/[,;]/g, ' ')
    .replace(/\b(cash|upi|gpay|paytm|phonepe|online|other|card|sale|sold|becha|expense|spent|kharcha|bought|kharida|add|stock|to|for|of|on|in|ka|ke|ki|ku|kosam|ammakam|ammina|ammanu|kharchu|kharchulu|konna|konnanu)\b/gi, ' ')
    .replace(/(?:^|\s+)(?:నేను|కొన్నాను|కొన్నాం|కొన్న|అమ్మకం|అమ్మిన|అమ్మాను|ఖర్చు|ఖర్చులు|కోసం|నగదు)(?:\s+|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseReminderDate(rawText, now = new Date()) {
  const clean = String(rawText || '').toLowerCase();
  let target = null;
  let humanDate = null;

  if (/\b(today|aaj|eeroju)\b/.test(clean) || clean.includes('ఈరోజు')) {
    target = new Date(now);
    humanDate = 'today';
  } else if (/\b(tomorrow|kal|repu)\b/.test(clean) || clean.includes('రేపు')) {
    target = new Date(now.getTime() + 24 * 3600 * 1000);
    humanDate = 'tomorrow';
  } else if (/\b(day after tomorrow|parso|parson|ellundi)\b/.test(clean) || clean.includes('ఎల్లుండి')) {
    target = new Date(now.getTime() + 2 * 24 * 3600 * 1000);
    humanDate = 'day after tomorrow';
  } else if (/\b(next week|agle hafte|vache vaaram|vache varam)\b/.test(clean) || clean.includes('వచ్చే వారం')) {
    target = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    humanDate = 'next week';
  }

  if (!target) return { dueAt: null, humanDate: null };

  // Optional time like "at 5 pm", "at 10:30 am", "5 baje", "5 gantalaku"
  const timeMatch = clean.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|gantalu|gantalaku)?\b/i);
  let hour = 9;
  let minute = 0;
  if (timeMatch && (clean.includes('am') || clean.includes('pm') || clean.includes('at ') || clean.includes('baje') || clean.includes('gantalu'))) {
    hour = Number(timeMatch[1]);
    minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = (timeMatch[3] || '').toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }

  target.setHours(hour, minute, 0, 0);
  const timeLabel = `${hour > 12 ? hour - 12 : hour === 0 ? 12 : hour}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  return {
    dueAt: target.toISOString(),
    humanDate: `${humanDate} at ${timeLabel}`,
  };
}

function extractCustomerName(rawText) {
  const clean = String(rawText || '').trim();
  const patterns = [
    /(?:^|[\s,])([a-zA-Z\u0C00-\u0C7F]{2,20}?)(?:కి|కు|ki|ku)?(?:\s+(?:₹|rs\.?\s*)?\d+(?:\.\d+)?|\s+(?:for|of))?\s+(?:అప్పు|బాకీ|udhaar|appu|baaki|credit)(?:$|[\s,])/i,
    /(?:^|[\s,])([a-zA-Z\u0C00-\u0C7F]{2,20}?)(?:\s+(?:₹|rs\.?\s*)?\d+(?:\.\d+)?|\s+(?:for|of))?\s+(?:చెల్లించాడు|చెల్లించారు|ఇచ్చాడు|ఇచ్చారు|chellinchadu|chellincharu|ichadu|icharu|paid|gave)(?:$|[\s,])/i,
    /\budhaar\s+(?:for|to|of)\s+([a-zA-Z\u0C00-\u0C7F][a-zA-Z\u0C00-\u0C7F\s]{1,25}?)(?:\s+(?:for|of|₹|\d|$))/i,
    /\bfor\s+([a-zA-Z\u0C00-\u0C7F][a-zA-Z\u0C00-\u0C7F\s]{1,25}?)(?:\s+(?:udhaar|credit|appu|baaki|₹|\d)|$)/i,
    /\b([a-zA-Z\u0C00-\u0C7F][a-zA-Z\u0C00-\u0C7F\s]{1,25}?)\s+(?:paid|gave|ne|ka|ko|ki)\b/i,
    /\bfrom\s+([a-zA-Z\u0C00-\u0C7F][a-zA-Z\u0C00-\u0C7F\s]{1,25}?)(?:\s|$)/i,
    /\bdoes\s+([a-zA-Z\u0C00-\u0C7F][a-zA-Z\u0C00-\u0C7F\s]{1,25}?)\s+owe\b/i,
  ];

  const stopWords = new Set([
    'sale', 'expense', 'udhaar', 'credit', 'money', 'rupees', 'roopayalu', 'roopayala',
    'cash', 'nagadu', 'upi', 'me', 'my', 'who', 'add', 'paid', 'appu', 'baaki',
    'నేను', 'అమ్మకం', 'ఖర్చు', 'ఎవరు', 'ఎవరికి', 'ఎవరి', 'ఎవరి వద్ద', 'బాకీ', 'అప్పు', 'ఉన్నారు', 'ఉంది'
  ]);
  for (const pat of patterns) {
    const m = clean.match(pat);
    if (m && m[1]) {
      const candidate = m[1].trim();
      if (!stopWords.has(candidate.toLowerCase())) {
        return candidate
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(' ');
      }
    }
  }
  return null;
}

/**
 * Extract structured intent and ONLY the slots explicitly present in the utterance.
 * Never invents missing amounts, items, payment types, or dates.
 */
function parseUtterance(rawText, { confidence = 1, now = new Date() } = {}) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { type: 'uncertain', reason: 'empty', rawText: text };
  }

  // Direct noise / low confidence guard
  if (confidence < 0.55 || /\[noisy\]|\[inaudible\]|\?\?\?/i.test(text)) {
    return { type: 'uncertain', reason: 'noisy_or_low_confidence', rawText: text };
  }

  const command = detectCommand(text);
  if (command) {
    return { type: 'command', command, rawText: text };
  }

  const ambiguousPair = detectAmbiguousNumbers(text, confidence);
  if (ambiguousPair) {
    return {
      type: 'ambiguous_amount',
      candidates: ambiguousPair,
      partialText: text,
      rawText: text,
    };
  }

  const lower = text.toLowerCase();
  const normalized = replaceNumberWords(text);

  // 1. Queries: weekly / daily summary, cash & UPI totals, udhaar queries, stock query, reminders list
  // Specific check for weekly expenses: "What are my expenses this week?", "expenses this week", Telugu "ee vaaram kharchulu"
  if (/\b(expense|expenses|kharcha|kharch|kharchu|kharchulu)\b/.test(lower) && /\b(this week|weekly|is hafte|is hafte ka|hafte|ee vaaram|ee varam)\b/.test(lower) || (lower.includes('ఖర్చు') && (lower.includes('వారం') || lower.includes('వార') || lower.includes('ఈ వారం')))) {
    return { type: 'intent', intent: 'expenses_weekly', slots: {}, rawText: text };
  }

  if ((/\b(week|weekly|is hafte|hafta|7 days|ee vaaram|ee varam)\b/.test(lower) || lower.includes('ఈ వారం')) && (/\b(summary|report|hisab|total|sales|lekka|vivaraalu)\b/.test(lower) || lower.includes('లెక్క') || lower.includes('వివరాలు'))) {
    return { type: 'intent', intent: 'summary_weekly', slots: {}, rawText: text };
  }

  const mentionsCashAndUpi = (/\b(cash|nagadu)\b/.test(lower) || lower.includes('నగదు')) && (/\bupi\b/.test(lower) || lower.includes('యూపీఐ'));
  const isTotalsQuery = (/\b(cash|upi|nagadu)\b/.test(lower) || lower.includes('నగదు')) && (/\b(total|totals|kitna|summary|how much|were|entha|hisab|lekka)\b/.test(lower) || lower.includes('ఎంత') || lower.includes('లెక్క'));
  const isDailyCashUpi = (/\b(today|today's|daily|aaj|eeroju)\b/.test(lower) || lower.includes('ఈరోజు')) && (/\b(cash|upi|nagadu)\b/.test(lower) || lower.includes('నగదు')) && !/\b(sold|bought|spent|becha|kharida|konna|ammina)\b/.test(lower) && extractCurrencyAmount(text) === null;

  if (mentionsCashAndUpi || isTotalsQuery || isDailyCashUpi) {
    const hasSaleVerb = /\b(sold|becha|bechi|ammina|ammanu|sale of)\b/.test(lower) || lower.includes('అమ్మాను');
    const hasAmount = extractCurrencyAmount(text) !== null;
    if (!hasSaleVerb && !hasAmount) {
      return { type: 'intent', intent: 'totals_query', slots: {}, rawText: text };
    }
  }

  if ((/\b(today|daily|aaj|eeroju)\b/.test(lower) || lower.includes('ఈరోజు')) && (/\b(summary|report|hisab|total|lekka|vivaraalu)\b/.test(lower) || lower.includes('లెక్క') || lower.includes('వివరాలు'))) {
    return { type: 'intent', intent: 'summary_daily', slots: {}, rawText: text };
  }

  if (/\b(summary|report|hisab|lekka|vivaraalu)\b/.test(lower) || lower.includes('లెక్క') || lower.includes('వివరాలు')) {
    if (!/\b(add|sale|expense|ammakam|kharchu)\b/.test(lower)) {
      return { type: 'intent', intent: 'summary_daily', slots: {}, rawText: text };
    }
  }

  if (/\b(who owes|owes me|kis kis|udhaar list|credit list|how much does|evaru ivvali|evaru baaki|evaru unnaru)\b/.test(lower) || lower.includes('ఎవరు ఇవ్వాలి') || lower.includes('ఎవరు బాకీ') || lower.includes('ఎవరు ఉన్నారు') || lower.includes('బాకీ ఉన్నారు') || lower.includes('ఎవరు')) {
    const isGenericDebtorList = /\b(who owes|owes me|who|evaru ivvali|evaru baaki|evaru)\b/.test(lower) || lower.includes('ఎవరు') || lower.includes('బాకీ ఉన్నారు');
    const customerNickname = isGenericDebtorList ? null : extractCustomerName(text);
    return { type: 'intent', intent: 'udhaar_query', slots: { customerNickname }, rawText: text };
  }

  if ((/\b(how many|kitni|kitna|left|remaining|check stock|stock of|enni|migilaayi)\b/.test(lower) || lower.includes('ఎన్ని') || lower.includes('మిగిలాయి')) && !/\b(sold|bought|add|konna|ammina)\b/.test(lower)) {
    const itemMatch = lower.match(/\b(?:how many|kitni|kitna|stock of|check stock|enni)\s+([a-zA-Z\u0C00-\u0C7F\s]+?)(?:\s+(?:are|is|left|remaining|bachi|bache|migilaayi|unnaayi|in stock)|\?|$)/i);
    const item = itemMatch ? cleanItemPhrase(itemMatch[1]) : cleanItemPhrase(text);
    return { type: 'intent', intent: 'stock_query', slots: { item: item || null }, rawText: text };
  }

  if (/\b(list reminders|my reminders|what reminders|due reminders|yaad|gurtulu)\b/.test(lower) && !/\b(remind me|gurtu cheyi)\b/.test(lower)) {
    return { type: 'intent', intent: 'reminder_list', slots: {}, rawText: text };
  }

  // 2. Reminder creation
  if (/\b(remind me|reminder|yaad dilana|yaad dila|gurtu cheyi|gurtu)\b/.test(lower) || lower.includes('గుర్తు చేయి')) {
    const { dueAt, humanDate } = parseReminderDate(text, now);
    let title = text
      .replace(/\b(please\s+)?remind\s+me\s+(to\s+)?/i, '')
      .replace(/\b(today|tomorrow|day after tomorrow|next week|aaj|kal|parso|repu|eeroju|ellundi|at\s+\d+(?::\d+)?\s*(?:am|pm)?)\b/gi, '')
      .replace(/\b(ka yaad dilana|yaad dilana|gurtu cheyi|gurtu)\b/gi, '')
      .replace(/గుర్తు చేయి|రేపు|ఈరోజు|ఎల్లుండి/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) title = null;
    return {
      type: 'intent',
      intent: 'reminder_add',
      slots: { title, dueAt, humanDate },
      rawText: text,
    };
  }

  // 3. Low-stock threshold setting
  if (/\b(threshold|low stock|alert)\b/.test(lower)) {
    const nums = [...normalized.matchAll(/\b(\d+)\b/g)].map((m) => Number(m[1]));
    const threshold = nums.length ? nums[nums.length - 1] : null;
    const item = cleanItemPhrase(
      text.replace(/\b(set|low|stock|threshold|alert|when|below|to|for|reach|reaches|\d+)\b/gi, ' ')
    );
    return {
      type: 'intent',
      intent: 'stock_threshold',
      slots: { item: item || null, threshold },
      rawText: text,
    };
  }

  // 4. Udhaar repayment ("Raju paid ₹50", Telugu "Raju ₹30 chellinchadu")
  if ((/\b(paid|repaid|returned|gave|diye|wapas|chellinchadu|chellincharu|ichadu|icharu)\b/.test(lower) || lower.includes('చెల్లించాడు') || lower.includes('చెల్లించారు') || lower.includes('ఇచ్చారు')) && !/\b(expense|spent|bought|cups|milk|bill|kharcha|kharchu)\b/.test(lower)) {
    const amount = extractCurrencyAmount(text) ?? (normalized.match(/\b(\d+(?:\.\d+)?)\b/) ? Number(normalized.match(/\b(\d+(?:\.\d+)?)\b/)[1]) : null);
    const customerNickname = extractCustomerName(text);
    return {
      type: 'intent',
      intent: 'udhaar_repay',
      slots: { customerNickname, amount },
      rawText: text,
    };
  }

  // 5. Udhaar credit ("Add ₹100 udhaar for Raju", Telugu "Raju ki ₹100 appu")
  if (/\b(udhaar|udhar|credit|khata|baaki|appu)\b/.test(lower) || lower.includes('అప్పు') || lower.includes('బాకీ')) {
    const amount = extractCurrencyAmount(text) ?? (normalized.match(/\b(\d+(?:\.\d+)?)\b/) ? Number(normalized.match(/\b(\d+(?:\.\d+)?)\b/)[1]) : null);
    const customerNickname = extractCustomerName(text);
    return {
      type: 'intent',
      intent: 'udhaar_add',
      slots: { customerNickname, amount },
      rawText: text,
    };
  }

  // 6. Stock purchase ("Bought 20 water bottles", "Add 10 cups to stock", "I bought 10 kg of sugar", Telugu "10 kg sugar konnanu")
  if ((/\b(bought|purchase|purchased|restock|stock|kharida|kharidi|aaya|konna|konnanu|konnam)\b/.test(lower) || lower.includes('కొన్నాను') || lower.includes('కొన్నాం') || lower.includes('కొన్న')) && !/\b(expense|kharcha|kharchu)\b/.test(lower)) {
    const amount = extractCurrencyAmount(text);
    // Remove currency segment before finding quantity & unit
    const withoutMoney = normalized.replace(/(?:₹|rs\.?)\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:rupees?|rupaye|roopayalu|roopayala|రూపాయలు|రూపాయల|rs\.?)/gi, '');
    
    // First, try extracting quantity and unit together (e.g. "10 kg of sugar")
    const unitExtract = extractQuantityAndUnit(withoutMoney);
    let quantity = unitExtract.quantity;
    let unit = unitExtract.unit;
    let item = unitExtract.cleanItem;

    if (quantity === null) {
      const qtyMatch = withoutMoney.match(/\b(\d+(?:\.\d+)?)\b/);
      quantity = qtyMatch ? Number(qtyMatch[1]) : null;
      item = cleanItemPhrase(
        withoutMoney.replace(/\b\d+(?:\.\d+)?\b/g, ' ').replace(/\b(bought|purchase|purchased|restock|stock|to|add|kharida|kharidi|ki|konna|konnanu|కొన్నాను|కొన్నాం)\b/gi, ' ')
      );
    } else {
      item = cleanItemPhrase(item);
    }

    return {
      type: 'intent',
      intent: 'stock_add',
      slots: { item: item || null, quantity, unit: unit || null, amount },
      rawText: text,
    };
  }

  // 7. Expense ("Expense, ₹40 for cups", "Spent 120 on milk", Telugu "Kharchu ₹40 cups kosam")
  if (/\b(expense|spent|kharcha|kharch|kharchu|kharchulu|paid for|bill)\b/.test(lower) || lower.includes('ఖర్చు') || lower.includes('ఖర్చులు')) {
    const amount = extractCurrencyAmount(text) ?? (normalized.match(/\b(\d+(?:\.\d+)?)\b/) ? Number(normalized.match(/\b(\d+(?:\.\d+)?)\b/)[1]) : null);
    const withoutAmount = normalized
      .replace(/(?:₹|rs\.?)\s*\d+(?:\.\d+)?/gi, ' ')
      .replace(/\b\d+(?:\.\d+)?\s*(?:rupees?|rupaye|roopayalu|roopayala|రూపాయలు|రూపాయల|rs\.?)\b/gi, ' ')
      .replace(/\b\d+(?:\.\d+)?\b/g, ' ');
    const item = cleanItemPhrase(
      withoutAmount.replace(/\b(expense|spent|kharcha|kharch|kharchu|kharchulu|paid|ke liye|on|for|kosam|ఖర్చు|ఖర్చులు)\b/gi, ' ')
    );
    return {
      type: 'intent',
      intent: 'expense',
      slots: { amount, item: item || null },
      rawText: text,
    };
  }

  // 8. Sale ("Sale, ₹50, cash", "Sold two teas for ₹30", "Sold 2 kg sugar for ₹80", Telugu "Ammakam ₹50 nagadu", "Rendu teelu ₹30 ammanu")
  if (/\b(sale|sold|sell|becha|bechi|bikri|ammakam|ammina|ammanu|ammaam)\b/.test(lower) || lower.includes('అమ్మకం') || lower.includes('అమ్మిన') || lower.includes('అమ్మాను') || extractPaymentType(text) || extractCurrencyAmount(text)) {
    const paymentType = extractPaymentType(text);
    let amount = extractCurrencyAmount(text);

    const withoutMoney = normalized.replace(/(?:₹|rs\.?)\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:rupees?|rupaye|rs\.?)|\bfor\s+\d+(?:\.\d+)?/gi, '');
    
    // Check if unit is attached to quantity in sale (e.g. "Sold 2 kg sugar", "2 packets of tea")
    const unitExtract = extractQuantityAndUnit(withoutMoney);
    let quantity = unitExtract.quantity;
    let unit = unitExtract.unit;
    let itemPhrase = unitExtract.cleanItem;

    if (quantity === null) {
      const numsRemaining = [...withoutMoney.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => Number(m[1]));
      if (amount !== null) {
        if (numsRemaining.length > 0) quantity = numsRemaining[0];
      } else if (numsRemaining.length === 1 && /\b(sale|sold|becha)\b/.test(lower)) {
        // Single number in "Sale 50 cash" -> amount is 50, quantity not specified (defaults to 1 only if item absent or generic)
        amount = numsRemaining[0];
      } else if (numsRemaining.length >= 2) {
        quantity = numsRemaining[0];
        amount = numsRemaining[1];
      }
      itemPhrase = cleanItemPhrase(
        withoutMoney
          .replace(/\b\d+(?:\.\d+)?\b/g, ' ')
          .replace(/\b(sale|sold|sell|becha|bechi|bikri|rupees|rupaye)\b/gi, ' ')
      );
    } else {
      itemPhrase = cleanItemPhrase(
        itemPhrase
          .replace(/\b(sale|sold|sell|becha|bechi|bikri|rupees|rupaye)\b/gi, ' ')
      );
      // If item is empty (e.g. "Sold 2 bottles"), use unit as the item for stock lookup
      if (!itemPhrase && unit) {
        itemPhrase = unit;
      }
    }

    // If item phrase resolves to a generic transaction word or empty, set to null so conversation asks or labels unspecified
    if (itemPhrase && /^(?:sale|ammakam|becha|bikri|item)$/i.test(itemPhrase.trim())) {
      itemPhrase = null;
    }

    return {
      type: 'intent',
      intent: 'sale',
      slots: {
        item: itemPhrase || null,
        quantity,
        unit: unit || null,
        amount,
        paymentType,
      },
      rawText: text,
    };
  }

  return { type: 'uncertain', reason: 'unrecognized', rawText: text };
}

module.exports = {
  parseUtterance,
  detectCommand,
  extractPaymentType,
  replaceNumberWords,
  parseReminderDate,
};

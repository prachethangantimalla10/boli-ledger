const { resolveAvailableLanguages, matchLanguageChoice, getLanguageByCode } = require('./languages');
const { parseUtterance, extractPaymentType, parseReminderDate, replaceNumberWords } = require('./nlu');
const {
  formatRupees,
  buildLanguageGreeting,
  buildPrivacyPrompt,
  buildHelpPrompt,
  buildUncertainAmountPrompt,
  buildPostActionPrompt,
} = require('./prompts');

/**
 * Shared 7-step voice call state machine for both Browser Demo calls and Exotel telephony calls.
 */
class ConversationEngine {
  constructor(ledgerService, options = {}) {
    this.ledger = ledgerService;
    this.sarvamConfigured = Boolean(options.sarvamConfigured);
    this.sessions = new Map();
  }

  startSession({ vendorId, callId, reportedSupportedCodes = null, source = 'voice_demo', initialLanguage = null } = {}) {
    const vendor = this.ledger.getVendor(vendorId);
    const id = callId || `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const availableLanguages = resolveAvailableLanguages({
      sarvamConfigured: this.sarvamConfigured,
      reportedSupportedCodes,
    });

    const selectedLang = initialLanguage
      ? getLanguageByCode(initialLanguage)
      : availableLanguages[0];

    const session = {
      callId: id,
      vendorId: vendor.id,
      vendorName: vendor.name,
      source,
      availableLanguages,
      language: selectedLang.code,
      slowerVoice: Boolean(vendor.slower_voice),
      state: 'LANGUAGE_SELECT',
      listeningActive: true,
      pendingDraft: null,
      missingField: null,
      ambiguousCandidates: null,
      lastSavedRef: null,
      lastPrompt: buildLanguageGreeting(selectedLang.code, availableLanguages),
      transcript: [],
      createdAt: new Date().toISOString(),
    };

    session.transcript.push({ speaker: 'agent', text: session.lastPrompt, state: session.state });
    this.sessions.set(id, session);
    return this.serializeSession(session);
  }

  getSession(callId) {
    return this.sessions.get(callId) || null;
  }

  endSession(callId) {
    const session = this.sessions.get(callId);
    if (!session) return null;
    session.state = 'ENDED';
    session.listeningActive = false;
    let goodbye = 'Thank you for using Boli Ledger. Listening has stopped. Goodbye.';
    if (session.language === 'hi-IN') {
      goodbye = 'बोली लेजर पर कॉल करने के लिए धन्यवाद। सुनना बंद कर दिया गया है। नमस्ते।';
    } else if (session.language === 'te-IN') {
      goodbye = 'బోలి లెడ్జర్ ఉపయోగించినందుకు ధన్యవాదాలు. వినడం ఆగిపోయింది. నమస్కారం.';
    }
    session.lastPrompt = goodbye;
    session.transcript.push({ speaker: 'agent', text: goodbye, state: 'ENDED' });
    return this.serializeSession(session);
  }

  serializeSession(session) {
    return {
      callId: session.callId,
      vendorId: session.vendorId,
      vendorName: session.vendorName,
      state: session.state,
      language: session.language,
      slowerVoice: session.slowerVoice,
      listeningActive: session.listeningActive,
      availableLanguages: session.availableLanguages.map((l, i) => ({
        code: l.code,
        name: l.name,
        nativeName: l.nativeName,
        dtmfKey: String(i + 1),
      })),
      pendingDraft: session.pendingDraft,
      missingField: session.missingField,
      lastSavedRef: session.lastSavedRef,
      reply: session.lastPrompt,
      transcript: session.transcript,
    };
  }

  respond(session, replyText, extra = {}) {
    session.lastPrompt = replyText;
    session.transcript.push({ speaker: 'agent', text: replyText, state: session.state });
    return {
      ...this.serializeSession(session),
      ...extra,
    };
  }

  handleTurn(callId, { text = '', dtmf = '', confidence = 1 } = {}) {
    const session = this.sessions.get(callId);
    if (!session) {
      throw new Error(`Call session "${callId}" not found.`);
    }
    if (session.state === 'ENDED') {
      return this.serializeSession(session);
    }

    const rawInput = String(dtmf || text || '').trim();
    const isDtmf = Boolean(dtmf && !text);
    if (rawInput) {
      session.transcript.push({
        speaker: 'caller',
        text: isDtmf ? `[Keypad ${dtmf}]` : rawInput,
        state: session.state,
      });
    }

    const expectingNumericSlot =
      session.state === 'COLLECT_MISSING' &&
      ['amount', 'quantity', 'threshold'].includes(session.missingField);

    // Universal global commands (repeat, slower, help, change language, end call)
    if (rawInput === '*' || /\b(repeat|say again|dobara)\b/i.test(rawInput)) {
      return this.respond(session, session.lastPrompt, { repeated: true });
    }
    if (rawInput === '#' || /\b(slower|slow down|dheere)\b/i.test(rawInput)) {
      session.slowerVoice = !session.slowerVoice;
      const msg = session.slowerVoice
        ? 'Okay, I will speak slower. ' + session.lastPrompt
        : 'Normal speaking speed restored. ' + session.lastPrompt;
      return this.respond(session, msg);
    }
    if ((!expectingNumericSlot && session.state !== 'LANGUAGE_SELECT' && session.state !== 'DISAMBIGUATE_AMOUNT' && rawInput === '8') || /\b(help|madad)\b/i.test(rawInput)) {
      return this.respond(session, buildHelpPrompt(session.language));
    }
    if ((!expectingNumericSlot && session.state !== 'LANGUAGE_SELECT' && session.state !== 'DISAMBIGUATE_AMOUNT' && rawInput === '9') || /\b(change language|switch language|bhasha)\b/i.test(rawInput)) {
      session.state = 'LANGUAGE_CHANGE';
      const menu = session.availableLanguages.map((l) => `${l.dtmfKey} for ${l.name}`).join(', ');
      return this.respond(session, `Choose your language: ${menu}.`);
    }
    if (/\b(end call|hang up|hangup|goodbye|band karo)\b/i.test(rawInput)) {
      return this.endSession(callId);
    }

    // Step 1: Language selection (or mid-call language change)
    if (session.state === 'LANGUAGE_SELECT' || session.state === 'LANGUAGE_CHANGE') {
      const matched = matchLanguageChoice(rawInput, session.availableLanguages);
      if (!matched) {
        const menu = session.availableLanguages.map((l) => `${l.dtmfKey} for ${l.name}`).join(', ');
        return this.respond(session, `Please say a supported language or press a number: ${menu}.`);
      }
      const wasInitial = session.state === 'LANGUAGE_SELECT';
      session.language = matched.code;
      session.state = 'LISTEN_ACTION';
      if (wasInitial) {
        return this.respond(session, `${matched.name} selected. ${buildPrivacyPrompt(session.language)}`);
      }
      return this.respond(session, `Language changed to ${matched.name}. What would you like to record?`);
    }

    // Undo last saved entry at any active state
    if (/\b(undo|undo last|undo last entry|pichla hatao)\b/i.test(rawInput)) {
      if (!session.lastSavedRef) {
        return this.respond(session, 'There is no recent saved entry in this call to undo. What would you like to do?');
      }
      try {
        this.ledger.undoEntry(session.vendorId, session.lastSavedRef, session.source);
        session.lastSavedRef = null;
        session.state = 'POST_ACTION';
        return this.respond(session, 'Last entry undone and removed from your ledger. ' + buildPostActionPrompt(session.language));
      } catch (err) {
        return this.respond(session, `Could not undo: ${err.message}`);
      }
    }

    // Step 4b: Ambiguous amount disambiguation ("Did you say ₹15 or ₹50?")
    if (session.state === 'DISAMBIGUATE_AMOUNT' && session.ambiguousCandidates) {
      const [optA, optB] = session.ambiguousCandidates;
      let chosen = null;
      if (rawInput === '1') chosen = optA;
      else if (rawInput === '2') chosen = optB;
      else {
        const num = Number(replaceNumberWords(rawInput).replace(/[^\d.]/g, ''));
        if (num === optA || num === optB) chosen = num;
      }

      if (chosen === null) {
        return this.respond(session, `Please press 1 for ${formatRupees(optA)}, or press 2 for ${formatRupees(optB)}.`);
      }

      const rebuiltText = session.ambiguousPartialText.replace(
        /(?:₹|rs\.?\s*)?\d+\s+(?:or|ya)\s+(?:₹|rs\.?\s*)?\d+\b|\b\d+\b/i,
        `₹${chosen}`
      );
      session.ambiguousCandidates = null;
      session.ambiguousPartialText = null;
      session.state = 'LISTEN_ACTION';
      return this.processFreshUtterance(session, rebuiltText, 1);
    }

    // Step 4c: Confirming stock going below zero before proceeding
    if (session.state === 'CONFIRM_NEGATIVE_STOCK' && session.pendingDraft) {
      if (rawInput === '1' || /\b(yes|confirm|allow|haan|save|sare|avunu)\b/i.test(rawInput) || rawInput === 'సరే') {
        session.pendingDraft.allowNegativeStock = true;
        session.state = 'CONFIRM_SAVE';
        return this.respond(session, this.buildReadbackPrompt(session.pendingDraft, session.language));
      }
      if (rawInput === '2' || rawInput === '0' || /\b(no|cancel|nahi|ruko|vaddu)\b/i.test(rawInput) || rawInput === 'వద్దు') {
        session.pendingDraft = null;
        session.state = 'LISTEN_ACTION';
        return this.respond(session, session.language === 'te-IN' ? 'రద్దు చేయబడింది. మీరు ఏమి నమోదు చేయాలనుకుంటున్నారు?' : 'Okay, cancelled. What else would you like to record?');
      }
      return this.respond(session, session.language === 'te-IN' ? 'స్టాక్ సున్నా కంటే తక్కువగా ఉండటానికి 1 నొక్కండి లేదా రద్దు చేయడానికి 2 నొక్కండి.' : 'Press 1 or say yes to allow stock below zero, or press 2 to cancel.');
    }

    // Step 4a: Collect one missing required field
    if (session.state === 'COLLECT_MISSING' && session.pendingDraft) {
      return this.handleMissingSlotInput(session, rawInput, confidence);
    }

    // Step 5: Read-back confirmation before writing to DB
    if (session.state === 'CONFIRM_SAVE' && session.pendingDraft) {
      if (rawInput === '1' || /\b(save|confirm|yes|haan|ok|theek|retry|sari|sare|avunu|sarainadi)\b/i.test(rawInput) || rawInput === 'సరే' || rawInput === 'అవును') {
        return this.commitPendingDraft(session);
      }
      if (rawInput === '2' || /\b(change|edit|no|nahi|badlo|kaadu|marchu|tappu)\b/i.test(rawInput) || rawInput === 'కాదు' || rawInput === 'మార్చు') {
        session.pendingDraft = null;
        session.missingField = null;
        session.state = 'LISTEN_ACTION';
        return this.respond(session, session.language === 'te-IN' ? 'సరే, మార్చుదాం. దయచేసి ఎంట్రీని మళ్లీ చెప్పండి లేదా కీప్యాడ్‌ని ఉపయోగించండి.' : 'Okay, let us change it. Please say the entry again or use the keypad.');
      }
      if (rawInput === '0' || /\b(cancel|stop|chhodo|vaddu|aapu)\b/i.test(rawInput) || rawInput === 'వద్దు') {
        session.pendingDraft = null;
        session.missingField = null;
        session.state = 'POST_ACTION';
        return this.respond(session, (session.language === 'te-IN' ? 'ఎంట్రీ రద్దు చేయబడింది. ' : 'Entry cancelled. ') + buildPostActionPrompt(session.language));
      }
      return this.respond(session, session.language === 'te-IN' ? "నిర్ధారించడానికి 1 నొక్కండి లేదా 'save' అనండి, మార్చడానికి 2 నొక్కండి, లేదా రద్దు చేయడానికి 0 నొక్కండి." : `Press 1 or say 'save' to confirm, press 2 or say 'change' to edit, or press 0 to cancel.`);
    }

    // Retry after DB/save failure
    if (session.state === 'RETRY_SAVE' && session.pendingDraft) {
      if (rawInput === '1' || /\b(retry|yes|try again|save)\b/i.test(rawInput)) {
        return this.commitPendingDraft(session);
      }
      session.pendingDraft = null;
      session.state = 'POST_ACTION';
      return this.respond(session, 'Okay, not saved. ' + buildPostActionPrompt(session.language));
    }

    // Step 7: Post-action continuation or finish
    if (session.state === 'POST_ACTION') {
      if (rawInput === '0') {
        return this.endSession(callId);
      }
      if (rawInput === '1') {
        session.state = 'LISTEN_ACTION';
        return this.respond(session, 'Listening. Tell me your next sale, expense, stock, udhaar, or reminder.');
      }
      if (rawInput === '2') {
        return this.speakSummary(session, 'today');
      }
      if (rawInput === '3') {
        return this.speakSummary(session, 'week');
      }
      session.state = 'LISTEN_ACTION';
    }

    // Step 3: Listen for natural action
    return this.processFreshUtterance(session, rawInput, confidence);
  }

  processFreshUtterance(session, rawInput, confidence) {
    const parsed = parseUtterance(rawInput, { confidence });

    if (parsed.type === 'uncertain') {
      // If user entered a bare number on keypad (e.g., "50"), ask what kind of entry it is rather than losing it.
      const bareNum = rawInput.match(/^\s*(\d+(?:\.\d+)?)\s*$/);
      if (bareNum) {
        session.pendingDraft = { intent: 'sale', amount: Number(bareNum[1]), item: 'Sale', quantity: 1 };
        session.state = 'COLLECT_MISSING';
        session.missingField = 'paymentType';
        return this.respond(
          session,
          `I got ${formatRupees(bareNum[1])}. Was this a cash sale, UPI sale, or other? Press 1 for cash, 2 for UPI, 3 for other, or say cancel.`
        );
      }
      return this.respond(session, buildUncertainAmountPrompt(session.language));
    }

    if (parsed.type === 'ambiguous_amount') {
      session.state = 'DISAMBIGUATE_AMOUNT';
      session.ambiguousCandidates = parsed.candidates;
      session.ambiguousPartialText = parsed.partialText;
      const [a, b] = parsed.candidates;
      return this.respond(session, `Did you say ${formatRupees(a)} or ${formatRupees(b)}? Press 1 for ${formatRupees(a)}, or 2 for ${formatRupees(b)}.`);
    }

    if (parsed.type === 'command') {
      if (parsed.command === 'end_call') return this.endSession(session.callId);
      if (parsed.command === 'help') return this.respond(session, buildHelpPrompt(session.language));
      return this.respond(session, 'What would you like to record or check?');
    }

    const { intent, slots } = parsed;

    // Immediate read-only queries (no write needed)
    if (intent === 'expenses_weekly') return this.speakWeeklyExpenses(session);
    if (intent === 'summary_daily') return this.speakSummary(session, 'today');
    if (intent === 'summary_weekly') return this.speakSummary(session, 'week');
    if (intent === 'totals_query') return this.speakCashUpiTotals(session);
    if (intent === 'udhaar_query') return this.speakUdhaarQuery(session, slots.customerNickname);
    if (intent === 'stock_query') return this.speakStockQuery(session, slots.item);
    if (intent === 'reminder_list') return this.speakReminders(session);

    // Mutating actions: validate required fields without ever inventing missing data
    session.pendingDraft = { intent, ...slots };
    return this.advanceDraftOrConfirm(session);
  }

  advanceDraftOrConfirm(session) {
    const d = session.pendingDraft;

    if (d.intent === 'sale') {
      if (!d.amount || d.amount <= 0) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'amount';
        return this.respond(session, 'What was the total sale amount in rupees? Say the amount or enter it on the keypad.');
      }
      if (!d.paymentType) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'paymentType';
        return this.respond(session, `Was ${formatRupees(d.amount)} paid by cash, UPI, or another method? Say cash or UPI, or press 1 for cash, 2 for UPI, 3 for other.`);
      }
      if (!d.quantity) d.quantity = 1;
      if (!d.item) {
        d.item = session.language === 'te-IN' ? 'వస్తువు' : 'Unspecified item';
      }

      // Check stock before read-back confirmation if item matches known stock
      const stockMatch = this.ledger.findStockItem(session.vendorId, d.item);
      if (stockMatch && Number(stockMatch.quantity) - Number(d.quantity) < 0 && !d.allowNegativeStock) {
        const projected = Number(stockMatch.quantity) - Number(d.quantity);
        session.state = 'CONFIRM_NEGATIVE_STOCK';
        return this.respond(
          session,
          `You have ${stockMatch.quantity} ${stockMatch.unit} of ${stockMatch.item_name} in stock. Selling ${d.quantity} will leave ${projected}. Press 1 or say yes to allow, or press 2 to cancel.`
        );
      }
    } else if (d.intent === 'expense') {
      if (!d.amount || d.amount <= 0) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'amount';
        return this.respond(session, 'How much was the expense in rupees? Say the amount or enter it on the keypad.');
      }
      if (!d.item) d.item = 'General expense';
    } else if (d.intent === 'stock_add') {
      if (!d.item) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'item';
        return this.respond(session, 'Which stock item did you buy?');
      }
      if (!d.quantity || d.quantity <= 0) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'quantity';
        return this.respond(session, `How many units of ${d.item} did you add? Say the count or enter it on the keypad.`);
      }
    } else if (d.intent === 'stock_threshold') {
      if (!d.item) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'item';
        return this.respond(session, 'Which stock item do you want to set a low-stock alert for?');
      }
      if (d.threshold === null || d.threshold === undefined) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'threshold';
        return this.respond(session, `At what minimum quantity should I warn you for ${d.item}?`);
      }
    } else if (d.intent === 'udhaar_add' || d.intent === 'udhaar_repay') {
      if (!d.customerNickname) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'customerNickname';
        return this.respond(session, 'What is the customer nickname?');
      }
      if (!d.amount || d.amount <= 0) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'amount';
        return this.respond(session, `What is the amount in rupees for ${d.customerNickname}?`);
      }
    } else if (d.intent === 'reminder_add') {
      if (!d.title) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'title';
        return this.respond(session, 'What should I remind you about?');
      }
      if (!d.dueAt) {
        session.state = 'COLLECT_MISSING';
        session.missingField = 'dueAt';
        return this.respond(session, `When should I remind you to ${d.title}? Say today, tomorrow, or next week.`);
      }
    }

    session.state = 'CONFIRM_SAVE';
    session.missingField = null;
    return this.respond(session, this.buildReadbackPrompt(d, session.language));
  }

  handleMissingSlotInput(session, rawInput, confidence) {
    if (/\b(cancel|stop|chhodo|vaddu)\b/i.test(rawInput) || rawInput === '0' || rawInput === 'వద్దు') {
      session.pendingDraft = null;
      session.missingField = null;
      session.state = 'POST_ACTION';
      return this.respond(session, 'Cancelled. ' + buildPostActionPrompt(session.language));
    }

    if (confidence < 0.55) {
      return this.respond(session, buildUncertainAmountPrompt(session.language));
    }

    // Protect conversational state: if caller switches to a new command or query instead of answering the slot
    const parsed = parseUtterance(rawInput, { confidence, now: new Date() });
    if (parsed.type === 'intent') {
      const isDifferentIntent = parsed.intent !== session.pendingDraft?.intent;
      const isFullRestatement =
        parsed.intent === session.pendingDraft?.intent &&
        parsed.slots &&
        Object.keys(parsed.slots).some((k) => parsed.slots[k] !== null && k !== session.missingField);

      if (isDifferentIntent || isFullRestatement) {
        session.pendingDraft = null;
        session.missingField = null;
        session.state = 'LISTEN_ACTION';
        return this.processFreshUtterance(session, rawInput, confidence);
      }
    }

    const field = session.missingField;
    const d = session.pendingDraft;

    if (field === 'paymentType') {
      let pt = extractPaymentType(rawInput);
      if (!pt) {
        if (rawInput === '1') pt = 'cash';
        else if (rawInput === '2') pt = 'upi';
        else if (rawInput === '3') pt = 'other';
      }
      if (!pt) {
        return this.respond(session, 'Please say cash, UPI, or other, or press 1 for cash, 2 for UPI, 3 for other.');
      }
      d.paymentType = pt;
      return this.advanceDraftOrConfirm(session);
    }

    if (field === 'amount' || field === 'quantity' || field === 'threshold') {
      const normalized = replaceNumberWords(rawInput);
      const m = normalized.match(/(\d+(?:\.\d+)?)/);
      if (!m) {
        return this.respond(session, buildUncertainAmountPrompt(session.language));
      }
      d[field] = Number(m[1]);
      return this.advanceDraftOrConfirm(session);
    }

    if (field === 'dueAt') {
      const { dueAt, humanDate } = parseReminderDate(rawInput);
      if (!dueAt) {
        return this.respond(session, 'Please say today, tomorrow, or next week, with an optional time like 5 PM.');
      }
      d.dueAt = dueAt;
      d.humanDate = humanDate;
      return this.advanceDraftOrConfirm(session);
    }

    if (field === 'customerNickname' || field === 'item' || field === 'title') {
      d[field] = rawInput.trim();
      return this.advanceDraftOrConfirm(session);
    }

    return this.advanceDraftOrConfirm(session);
  }

  buildReadbackPrompt(d, langCode = 'en-IN') {
    if (langCode === 'te-IN') {
      if (d.intent === 'sale') {
        const unitLabel = d.unit ? ` ${d.unit}` : '';
        let itemLabel = d.item || 'వస్తువు';
        itemLabel = itemLabel.replace(/(?:\s+|[లవు]*)?(?:కి|కు)$/u, '').trim();
        const qtyText = d.quantity && d.quantity !== 1 ? `${d.quantity}${unitLabel} ${itemLabel}` : `${itemLabel}`;
        const payType = d.paymentType === 'cash' ? 'నగదు' : d.paymentType.toUpperCase();
        return `${qtyText}, ${formatRupees(d.amount)} ${payType} అమ్మకం. సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'expense') {
        return `${d.item} కోసం ${formatRupees(d.amount)} ఖర్చు నమోదయింది. సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'stock_add') {
        const unitName = d.unit === 'kg' ? 'కిలోగ్రాములు' : d.unit === 'g' ? 'గ్రాములు' : d.unit === 'litre' ? 'లీటర్లు' : d.unit || 'యూనిట్లు';
        return `స్టాక్‌కి ${d.quantity} ${unitName} ${d.item} జోడించాలా? సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'stock_threshold') {
        return `${d.item} కోసం తక్కువ స్టాక్ హెచ్చరిక ${d.threshold} యూనిట్లు వద్ద సెట్ చేయాలా? సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'udhaar_add') {
        return `${d.customerNickname} కి ${formatRupees(d.amount)} అప్పు నమోదు చేయాలా? సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'udhaar_repay') {
        return `${d.customerNickname} నుండి ${formatRupees(d.amount)} చెల్లింపు నమోదు చేయాలా? సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      if (d.intent === 'reminder_add') {
        return `${d.humanDate} కి ${d.title} గుర్తు చేయాలా? సేవ్ చేయడానికి 1 నొక్కండి లేదా 'save' అనండి. మార్చడానికి 2 నొక్కండి.`;
      }
      return 'సేవ్ చేయడానికి 1 లేదా మార్చడానికి 2 నొక్కండి.';
    }

    if (d.intent === 'sale') {
      const unitLabel = d.unit ? ` ${d.unit}` : '';
      const qtyText = d.quantity && d.quantity !== 1 ? `${d.quantity}${unitLabel} of ${d.item}` : `${d.item}`;
      return `I heard a ${d.paymentType.toUpperCase()} sale of ${qtyText} for ${formatRupees(d.amount)}. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'expense') {
      return `I heard an expense of ${formatRupees(d.amount)} for ${d.item}. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'stock_add') {
      const unitName = d.unit === 'kg' ? 'kilograms' : d.unit === 'g' ? 'grams' : d.unit === 'litre' ? 'litres' : d.unit || 'units';
      const costNote = d.amount ? ` costing ${formatRupees(d.amount)}` : '';
      return `Add ${d.quantity} ${unitName} of ${d.item} to stock. Is that right? Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'stock_threshold') {
      return `Set low-stock alert for ${d.item} at ${d.threshold} units. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'udhaar_add') {
      return `I heard ${formatRupees(d.amount)} udhaar credit for ${d.customerNickname}. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'udhaar_repay') {
      return `I heard a repayment of ${formatRupees(d.amount)} from ${d.customerNickname}. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    if (d.intent === 'reminder_add') {
      return `I heard a reminder to ${d.title}, for ${d.humanDate}. Press 1 or say 'save.' Press 2 or say 'change.'`;
    }
    return `Press 1 to save or 2 to change.`;
  }

  commitPendingDraft(session) {
    const d = session.pendingDraft;
    const isTe = session.language === 'te-IN';
    try {
      let savedMessage = isTe ? 'సేవ్ అయింది.' : 'Saved.';

      if (d.intent === 'sale') {
        const { sale, stockWarning } = this.ledger.createSale(session.vendorId, {
          item: d.item,
          quantity: d.quantity,
          unit: d.unit || null,
          amount: d.amount,
          paymentType: d.paymentType,
          allowNegativeStock: Boolean(d.allowNegativeStock),
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'sale', entityId: sale.id };
        const summary = this.ledger.getPeriodSummary(session.vendorId, 'today');
        if (isTe) {
          savedMessage = `నమోదయింది. ఈరోజు మొత్తం అమ్మకాలు ${formatRupees(summary.salesTotal)}.`;
          if (stockWarning) {
            savedMessage += ` తక్కువ స్టాక్ హెచ్చరిక: ${stockWarning.itemName} కేవలం ${stockWarning.remaining} ${stockWarning.unit} మాత్రమే మిగిలింది.`;
          }
        } else {
          savedMessage = `Saved. Today's recorded sales are ${formatRupees(summary.salesTotal)}.`;
          if (stockWarning) {
            savedMessage += ` Low stock warning: only ${stockWarning.remaining} ${stockWarning.unit} of ${stockWarning.itemName} left.`;
          }
        }
      } else if (d.intent === 'expense') {
        const expense = this.ledger.createExpense(session.vendorId, {
          amount: d.amount,
          item: d.item,
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'expense', entityId: expense.id };
        const summary = this.ledger.getPeriodSummary(session.vendorId, 'today');
        savedMessage = isTe
          ? `నమోదయింది. ఈరోజు మొత్తం ఖర్చులు ${formatRupees(summary.expensesTotal)}.`
          : `Saved. Today's recorded expenses are ${formatRupees(summary.expensesTotal)}.`;
      } else if (d.intent === 'stock_add') {
        const unitCost = d.amount && d.quantity ? Math.round((d.amount / d.quantity) * 100) / 100 : null;
        const item = this.ledger.addOrUpdateStockPurchase(session.vendorId, {
          itemName: d.item,
          quantity: d.quantity,
          unit: d.unit || 'pcs',
          unitCost,
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'stock_purchase', entityId: item.id, stockItemId: item.id, delta: d.quantity };
        savedMessage = isTe
          ? `నమోదయింది. ఇప్పుడు మీ వద్ద ${item.quantity} ${item.unit} ${item.item_name} స్టాక్ ఉంది.`
          : `Saved. You now have ${item.quantity} ${item.unit} of ${item.item_name} in stock.`;
      } else if (d.intent === 'stock_threshold') {
        const match = this.ledger.findStockItem(session.vendorId, d.item);
        if (!match) {
          throw new Error(`No stock item named "${d.item}" found.`);
        }
        const updated = this.ledger.updateStockItem(
          session.vendorId,
          match.id,
          { lowStockThreshold: d.threshold },
          session.source
        );
        savedMessage = isTe
          ? `నమోదయింది. ${updated.item_name} తక్కువ స్టాక్ అలర్ట్ ఇప్పుడు ${updated.low_stock_threshold} ${updated.unit}.`
          : `Saved. Low-stock alert for ${updated.item_name} is now ${updated.low_stock_threshold} ${updated.unit}.`;
      } else if (d.intent === 'udhaar_add') {
        const { account, transaction } = this.ledger.recordUdhaar(session.vendorId, {
          nickname: d.customerNickname,
          txType: 'credit',
          amount: d.amount,
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'udhaar_transaction', entityId: transaction.id };
        savedMessage = isTe
          ? `నమోదయింది. ${account.nickname} అప్పు బాకీ ఇప్పుడు ${formatRupees(account.balance)}.`
          : `Saved. ${account.nickname}'s udhaar balance is now ${formatRupees(account.balance)}.`;
      } else if (d.intent === 'udhaar_repay') {
        const { account, transaction } = this.ledger.recordUdhaar(session.vendorId, {
          nickname: d.customerNickname,
          txType: 'repayment',
          amount: d.amount,
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'udhaar_transaction', entityId: transaction.id };
        savedMessage = isTe
          ? `నమోదయింది. ${account.nickname} మిగిలిన బాకీ ${formatRupees(account.balance)}.`
          : `Saved. ${account.nickname} now owes ${formatRupees(account.balance)}.`;
      } else if (d.intent === 'reminder_add') {
        const reminder = this.ledger.createReminder(session.vendorId, {
          title: d.title,
          dueAt: d.dueAt,
          source: session.source,
        });
        session.lastSavedRef = { entityType: 'reminder', entityId: reminder.id };
        savedMessage = isTe
          ? `రిమైండర్ సేవ్ అయింది: ${reminder.title}.`
          : `Saved reminder to ${reminder.title}. It will show on your Boli Ledger website.`;
      }

      session.pendingDraft = null;
      session.missingField = null;
      session.state = 'POST_ACTION';
      return this.respond(session, `${savedMessage} ${buildPostActionPrompt(session.language)}`, { saved: true });
    } catch (err) {
      session.state = 'RETRY_SAVE';
      return this.respond(
        session,
        `Sorry, it was not saved because ${err.message} Say 'retry' or press 1 to try again, or press 2 to cancel.`,
        { saveFailed: true, error: err.message }
      );
    }
  }

  speakWeeklyExpenses(session) {
    const weekly = this.ledger.getWeeklyExpenses(session.vendorId);
    let msg = '';
    if (session.language === 'te-IN') {
      if (weekly.count === 0 || weekly.total === 0) {
        msg = `ఈ వారం (${weekly.startDateDisplay} నుండి ${weekly.endDateDisplay}) మీకు ఎలాంటి ఖర్చులు నమోదు కాలేదు. `;
      } else {
        msg = `ఈ వారం సోమవారం ${weekly.startDateDisplay} నుండి ఆదివారం ${weekly.endDateDisplay} వరకు మీ మొత్తం ఖర్చులు ${formatRupees(weekly.total)}. `;
        const cats = Object.entries(weekly.categoryBreakdown)
          .map(([c, amt]) => `${c}: ${formatRupees(amt)}`)
          .join(', ');
        if (cats) {
          msg += `వివరాలు: ${cats}. `;
        }
      }
    } else if (weekly.count === 0 || weekly.total === 0) {
      msg = `You have no expenses recorded this week (${weekly.startDateDisplay} to ${weekly.endDateDisplay}). `;
    } else {
      msg = `Your total expenses this week from Monday ${weekly.startDateDisplay} to Sunday ${weekly.endDateDisplay} are ${formatRupees(weekly.total)}. `;
      const cats = Object.entries(weekly.categoryBreakdown)
        .map(([c, amt]) => `${c}: ${formatRupees(amt)}`)
        .join(', ');
      if (cats) {
        msg += `Breakdown: ${cats}. `;
      }
    }
    session.state = 'POST_ACTION';
    return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
  }

  speakSummary(session, period) {
    const isTe = session.language === 'te-IN';
    const isHi = session.language === 'hi-IN';
    const s = this.ledger.getPeriodSummary(session.vendorId, period);
    let msg = '';
    if (isTe) {
      const pLabel = period === 'week' ? 'ఈ వారం' : 'ఈరోజు';
      msg = `${pLabel} మొత్తం అమ్మకాలు ${formatRupees(s.salesTotal)} (${s.salesCount} అమ్మకాలు). `;
      msg += `నగదు ${formatRupees(s.cashTotal)}, మరియు UPI ${formatRupees(s.upiTotal)}. `;
      msg += `మొత్తం ఖర్చులు ${formatRupees(s.expensesTotal)}. `;
      if (s.udhaar.outstandingTotal > 0) {
        msg += `రావాల్సిన మొత్తం అప్పు ${formatRupees(s.udhaar.outstandingTotal)}. `;
      }
      if (s.stock.lowStockCount > 0) {
        const names = s.stock.lowStockItems.map((i) => i.item_name).join(', ');
        msg += `తక్కువ స్టాక్ హెచ్చరిక: ${names}. `;
      }
    } else if (isHi) {
      const pLabel = period === 'week' ? 'इस हफ्ते की' : 'आज की';
      msg = `${pLabel} कुल बिक्री ${formatRupees(s.salesTotal)} है (${s.salesCount} बिक्री)। `;
      msg += `नकद ${formatRupees(s.cashTotal)}, और UPI ${formatRupees(s.upiTotal)}। `;
      msg += `कुल खर्च ${formatRupees(s.expensesTotal)}। `;
      if (s.udhaar.outstandingTotal > 0) {
        msg += `कुल बाकी उधार ${formatRupees(s.udhaar.outstandingTotal)}। `;
      }
      if (s.stock.lowStockCount > 0) {
        const names = s.stock.lowStockItems.map((i) => i.item_name).join(', ');
        msg += `कम स्टॉक चेतावनी: ${names}। `;
      }
    } else {
      const label = period === 'week' ? "This week's" : "Today's";
      msg = `${label} recorded sales are ${formatRupees(s.salesTotal)} across ${s.salesCount} sales. `;
      msg += `Recorded cash is ${formatRupees(s.cashTotal)}, and recorded UPI is ${formatRupees(s.upiTotal)} (not payment-verified). `;
      msg += `Recorded expenses are ${formatRupees(s.expensesTotal)}. `;
      if (s.udhaar.outstandingTotal > 0) {
        msg += `Total udhaar owed to you is ${formatRupees(s.udhaar.outstandingTotal)}. `;
      }
      if (s.stock.lowStockCount > 0) {
        const names = s.stock.lowStockItems.map((i) => i.item_name).join(', ');
        msg += `Low stock alert for: ${names}. `;
      }
    }
    session.state = 'POST_ACTION';
    return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
  }

  speakCashUpiTotals(session) {
    const isTe = session.language === 'te-IN';
    const isHi = session.language === 'hi-IN';
    const s = this.ledger.getPeriodSummary(session.vendorId, 'today');
    let msg = '';
    if (isTe) {
      msg = `ఈరోజు లెక్కలు: నగదు ${formatRupees(s.cashTotal)}, UPI ${formatRupees(s.upiTotal)}, మరియు ఇతరాలు ${formatRupees(s.otherTotal)}. ఈ లెక్కలు పేమెంట్ ధృవీకరించినవి కావు. `;
    } else if (isHi) {
      msg = `आज का हिसाब: नकद ${formatRupees(s.cashTotal)}, UPI ${formatRupees(s.upiTotal)}, और अन्य ${formatRupees(s.otherTotal)}। ये आंकड़े भुगतान सत्यापित नहीं हैं। `;
    } else {
      msg = `Today's vendor-recorded totals are: Cash ${formatRupees(s.cashTotal)}, UPI ${formatRupees(s.upiTotal)}, and Other ${formatRupees(s.otherTotal)}. These figures are not payment-verified. `;
    }
    session.state = 'POST_ACTION';
    return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
  }

  speakUdhaarQuery(session, customerNickname) {
    const isTe = session.language === 'te-IN';
    const isHi = session.language === 'hi-IN';
    const accounts = this.ledger.listUdhaarAccounts(session.vendorId);
    if (customerNickname) {
      const match = this.ledger.findUdhaarAccount(session.vendorId, customerNickname);
      let msg;
      if (isTe) {
        msg = match
          ? `${match.nickname} ${formatRupees(match.balance)} బాకీ ఉన్నారు. `
          : `${customerNickname} పేరుతో ఎలాంటి అప్పు బాకీ లేదు. `;
      } else if (isHi) {
        msg = match
          ? `${match.nickname} पर ${formatRupees(match.balance)} उधार बाकी है। `
          : `${customerNickname} के नाम पर कोई उधार बाकी नहीं है। `;
      } else {
        msg = match
          ? `${match.nickname} owes ${formatRupees(match.balance)}. `
          : `No udhaar balance found for ${customerNickname}. `;
      }
      session.state = 'POST_ACTION';
      return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
    }

    const debtors = accounts.filter((a) => Number(a.balance) > 0);
    if (debtors.length === 0) {
      session.state = 'POST_ACTION';
      const noDebtors = isTe
        ? 'ప్రస్తుతం ఎవరూ అప్పు బాకీ లేరు. '
        : isHi
        ? 'फिलहाल किसी पर कोई उधार बाकी नहीं है। '
        : 'Nobody currently owes udhaar. ';
      return this.respond(session, `${noDebtors}${buildPostActionPrompt(session.language)}`);
    }

    let listText;
    if (isTe) {
      listText = debtors.map((d) => `${d.nickname} ${formatRupees(d.balance)}`).join(', ') + ' బాకీ ఉన్నారు';
    } else if (isHi) {
      listText = debtors.map((d) => `${d.nickname} पर ${formatRupees(d.balance)}`).join(', ') + ' उधार बाकी है';
    } else {
      listText = debtors.map((d) => `${d.nickname} owes ${formatRupees(d.balance)}`).join(', ');
    }
    session.state = 'POST_ACTION';
    return this.respond(session, `${listText}. ${buildPostActionPrompt(session.language)}`);
  }

  speakStockQuery(session, itemName) {
    if (itemName) {
      const match = this.ledger.findStockItem(session.vendorId, itemName);
      const msg = match
        ? `You have ${match.quantity} ${match.unit} of ${match.item_name} left.${Number(match.quantity) <= Number(match.low_stock_threshold) ? ' Stock is low.' : ''} `
        : `I could not find ${itemName} in your stock list. `;
      session.state = 'POST_ACTION';
      return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
    }
    const items = this.ledger.listStock(session.vendorId);
    const msg = items.length
      ? items.map((i) => `${i.item_name}: ${i.quantity} ${i.unit}`).join(', ') + '. '
      : 'No stock items recorded yet. ';
    session.state = 'POST_ACTION';
    return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
  }

  speakReminders(session) {
    const pending = this.ledger.listReminders(session.vendorId).filter((r) => !r.completed);
    const msg = pending.length
      ? `You have ${pending.length} pending reminder(s): ${pending.slice(0, 3).map((r) => r.title).join('; ')}. `
      : 'You have no pending reminders. ';
    session.state = 'POST_ACTION';
    return this.respond(session, `${msg}${buildPostActionPrompt(session.language)}`);
  }
}

module.exports = {
  ConversationEngine,
};

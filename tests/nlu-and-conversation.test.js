const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase, seedDemoData } = require('../src/db/database');
const { LedgerService } = require('../src/db/ledgerService');
const { parseUtterance } = require('../src/voice/nlu');
const { ConversationEngine } = require('../src/voice/conversationEngine');

function setupEngine() {
  const db = createDatabase(':memory:');
  seedDemoData(db);
  const ledger = new LedgerService(db);
  const engine = new ConversationEngine(ledger, { sarvamConfigured: false });
  return { db, ledger, engine };
}

function startAndPickEnglish(engine, vendorId = 'asha-tea') {
  const s = engine.startSession({ vendorId });
  const res = engine.handleTurn(s.callId, { dtmf: '1' });
  assert.equal(res.language, 'en-IN');
  assert.match(res.reply, /does not move or verify money/i);
  assert.equal(res.listeningActive, true);
  return s.callId;
}

describe('Voice NLU Extraction (No Invented Slots)', () => {
  it('extracts present slots and never invents missing payment type or amount', () => {
    const p1 = parseUtterance('Sold two teas for ₹30');
    assert.equal(p1.intent, 'sale');
    assert.equal(p1.slots.quantity, 2);
    assert.equal(p1.slots.amount, 30);
    assert.equal(p1.slots.paymentType, null);

    const p2 = parseUtterance('Sale, ₹50, cash');
    assert.equal(p2.intent, 'sale');
    assert.equal(p2.slots.amount, 50);
    assert.equal(p2.slots.paymentType, 'cash');

    const p3 = parseUtterance('[noisy] sale', { confidence: 0.3 });
    assert.equal(p3.type, 'uncertain');

    const p4 = parseUtterance('Sale for ₹15 or ₹50');
    assert.equal(p4.type, 'ambiguous_amount');
    assert.deepEqual(p4.candidates, [15, 50]);
  });
});

describe('Complete Call Conversations (7-Step Flow)', () => {
  it('completes a sale conversation with missing payment type asked, read-back before save, save, and hang-up', () => {
    const { ledger, engine } = setupEngine();
    const before = ledger.getPeriodSummary('asha-tea', 'today').salesTotal;

    const callId = startAndPickEnglish(engine);
    const r1 = engine.handleTurn(callId, { text: 'Sold two teas for ₹30' });
    assert.equal(r1.state, 'COLLECT_MISSING');
    assert.match(r1.reply, /cash, UPI, or another method/i);
    // Nothing written before confirmation
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').salesTotal, before);

    const r2 = engine.handleTurn(callId, { text: 'cash' });
    assert.equal(r2.state, 'CONFIRM_SAVE');
    assert.match(r2.reply, /Press 1 or say 'save\.?'/i);
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').salesTotal, before);

    const r3 = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(r3.saved, true);
    assert.match(r3.reply, /Saved\./i);
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').salesTotal, before + 30);

    const r4 = engine.handleTurn(callId, { dtmf: '0' });
    assert.equal(r4.state, 'ENDED');
    assert.equal(r4.listeningActive, false);
  });

  it('completes an expense conversation and supports undo last entry', () => {
    const { ledger, engine } = setupEngine();
    const beforeExp = ledger.getPeriodSummary('asha-tea', 'today').expensesTotal;
    const callId = startAndPickEnglish(engine);

    const r1 = engine.handleTurn(callId, { text: 'Expense, ₹40 for cups' });
    assert.equal(r1.state, 'CONFIRM_SAVE');
    const r2 = engine.handleTurn(callId, { text: 'save' });
    assert.equal(r2.saved, true);
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').expensesTotal, beforeExp + 40);

    const r3 = engine.handleTurn(callId, { text: 'undo last entry' });
    assert.match(r3.reply, /undone/i);
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').expensesTotal, beforeExp);
  });

  it('completes stock purchase and stock-reducing sale conversation', () => {
    const { ledger, engine } = setupEngine();
    const startQty = ledger.findStockItem('asha-tea', 'Water bottle').quantity;
    const callId = startAndPickEnglish(engine);

    // Read back says: Add 10 kilograms of sugar to stock. Is that right?
    const buySugar = engine.handleTurn(callId, { text: 'I bought 10 kg of sugar' });
    assert.equal(buySugar.state, 'CONFIRM_SAVE');
    assert.match(buySugar.reply, /Add 10 kilograms of sugar to stock/i);
    const savedSugar = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(savedSugar.saved, true);
    const sugarInDb = ledger.findStockItem('asha-tea', 'sugar');
    assert.equal(sugarInDb.quantity, 10);
    assert.equal(sugarInDb.unit, 'kg');

    // Sell 2 kg sugar for 80 cash
    engine.handleTurn(callId, { text: 'Sold 2 kg sugar for ₹80 cash' });
    const savedSugarSale = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(savedSugarSale.saved, true);
    assert.equal(ledger.findStockItem('asha-tea', 'sugar').quantity, 8);

    engine.handleTurn(callId, { text: 'Bought 20 water bottles' });
    const s1 = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(s1.saved, true);
    assert.equal(ledger.findStockItem('asha-tea', 'Water bottle').quantity, startQty + 20);

    engine.handleTurn(callId, { text: 'Sold 3 water bottles for ₹60 UPI' });
    const s2 = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(s2.saved, true);
    assert.equal(ledger.findStockItem('asha-tea', 'Water bottle').quantity, startQty + 17);

    const q = engine.handleTurn(callId, { text: 'How many bottles are left?' });
    assert.match(q.reply, new RegExp(`${startQty + 17}`));
  });

  it('completes new udhaar, repayment, and who owes me money conversation', () => {
    const { ledger, engine } = setupEngine();
    const callId = startAndPickEnglish(engine);

    engine.handleTurn(callId, { text: 'Add ₹100 udhaar for Raju' });
    engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(ledger.findUdhaarAccount('asha-tea', 'Raju').balance, 220);

    engine.handleTurn(callId, { text: 'Raju paid ₹50' });
    engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(ledger.findUdhaarAccount('asha-tea', 'Raju').balance, 170);

    const who = engine.handleTurn(callId, { text: 'Who owes me money?' });
    assert.match(who.reply, /Raju owes ₹170/i);
  });

  it('answers cash/UPI totals, weekly summary, weekly expenses, and creates a reminder with confirmed date', () => {
    const { ledger, engine } = setupEngine();
    const callId = startAndPickEnglish(engine);

    // Record an expense first - verify item does NOT include stray currency symbol '₹ cups'
    const expTurn = engine.handleTurn(callId, { text: 'Expense, ₹40 for cups' });
    assert.equal(expTurn.state, 'CONFIRM_SAVE');
    assert.match(expTurn.reply, /expense of ₹40 for cups\./i);
    assert.doesNotMatch(expTurn.reply, /₹ cups/);
    engine.handleTurn(callId, { dtmf: '1' });

    // Ask "What are my expenses this week?"
    const expWeek = engine.handleTurn(callId, { text: 'What are my expenses this week?' });
    assert.match(expWeek.reply, /Monday/i);
    assert.match(expWeek.reply, /Sunday/i);
    assert.match(expWeek.reply, /₹40/);

    // Exact phrase: "Today's cash & UPI" must return totals without entering sale flow
    const totalsExact = engine.handleTurn(callId, { text: "Today's cash & UPI" });
    assert.equal(totalsExact.state, 'POST_ACTION');
    assert.match(totalsExact.reply, /Cash ₹\d+, UPI ₹\d+/i);
    assert.doesNotMatch(totalsExact.reply, /total sale amount/i);

    const totals = engine.handleTurn(callId, { text: "What were today's cash and UPI totals?" });
    assert.match(totals.reply, /not payment-verified/i);

    const weekly = engine.handleTurn(callId, { text: "Give me this week's summary" });
    assert.match(weekly.reply, /This week's recorded sales/i);

    const rem = engine.handleTurn(callId, { text: 'Remind me to buy cups tomorrow' });
    assert.equal(rem.state, 'CONFIRM_SAVE');
    assert.match(rem.reply, /tomorrow at 9:00 AM/i);
    const savedRem = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(savedRem.saved, true);
    assert.ok(ledger.listReminders('asha-tea').some((r) => /buy cups/i.test(r.title)));
  });

  it('recovers cleanly when user interrupts incomplete command with a new query or command', () => {
    const { ledger, engine } = setupEngine();
    const callId = startAndPickEnglish(engine);

    // Incomplete sale (missing amount) puts session in COLLECT_MISSING
    const incomplete = engine.handleTurn(callId, { text: 'cash sale' });
    assert.equal(incomplete.state, 'COLLECT_MISSING');
    assert.equal(incomplete.missingField, 'amount');

    // User interrupts with "Today's cash & UPI" instead of providing the missing amount
    const interruptQuery = engine.handleTurn(callId, { text: "Today's cash & UPI" });
    assert.equal(interruptQuery.state, 'POST_ACTION');
    assert.match(interruptQuery.reply, /Cash ₹\d+, UPI ₹\d+/i);
    assert.doesNotMatch(interruptQuery.reply, /total sale amount/i);

    // Next command is an expense - must be processed as an expense, NOT swallowed into old sale
    const nextExp = engine.handleTurn(callId, { text: 'Expense, ₹40 for cups' });
    assert.equal(nextExp.state, 'CONFIRM_SAVE');
    assert.match(nextExp.reply, /expense of ₹40 for cups\./i);
    assert.doesNotMatch(nextExp.reply, /₹ cups/);

    const savedExp = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(savedExp.saved, true);
    assert.equal(savedExp.lastSavedRef.entityType, 'expense');
  });

  it('handles misheard/noisy amounts, ambiguous pair disambiguation, keypad correction, slower/repeat, and language change', () => {
    const { ledger, engine } = setupEngine();
    const callId = startAndPickEnglish(engine);

    // Noisy utterance
    const noisy = engine.handleTurn(callId, { text: 'sale', confidence: 0.3 });
    assert.match(noisy.reply, /did not catch the amount/i);

    // Ambiguous 15 or 50 -> choose 2 (₹50) -> ask payment type -> choose 1 (cash) -> save
    const amb = engine.handleTurn(callId, { text: 'Sale for ₹15 or ₹50' });
    assert.equal(amb.state, 'DISAMBIGUATE_AMOUNT');
    const picked50 = engine.handleTurn(callId, { dtmf: '2' });
    assert.equal(picked50.state, 'COLLECT_MISSING');
    const pickedCash = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(pickedCash.state, 'CONFIRM_SAVE');
    assert.match(pickedCash.reply, /₹50/);

    // User presses 2 to change instead of saving, then enters new sale via keypad & speech
    const changed = engine.handleTurn(callId, { dtmf: '2' });
    assert.equal(changed.state, 'LISTEN_ACTION');

    // Slower & repeat controls
    const slower = engine.handleTurn(callId, { dtmf: '#' });
    assert.equal(slower.slowerVoice, true);
    const repeated = engine.handleTurn(callId, { dtmf: '*' });
    assert.equal(repeated.repeated, true);

    // Change language mid-call
    const langMenu = engine.handleTurn(callId, { dtmf: '9' });
    assert.equal(langMenu.state, 'LANGUAGE_CHANGE');
    const hindi = engine.handleTurn(callId, { dtmf: '2' });
    assert.equal(hindi.language, 'hi-IN');

    // Test regional Tamil & Telugu selection
    const langMenu2 = engine.handleTurn(callId, { dtmf: '9' });
    const tamil = engine.handleTurn(callId, { text: 'Tamil' });
    assert.equal(tamil.language, 'ta-IN');

    // Confirm a new sale cleanly in Tamil
    engine.handleTurn(callId, { text: 'Sale, ₹25, cash' });
    const saved = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(saved.saved, true);
    assert.ok(ledger.listSales('asha-tea').some((s) => s.amount === 25));
  });

  it('never pretends success if database save fails and offers retry', () => {
    const { db, engine } = setupEngine();
    const callId = startAndPickEnglish(engine);
    engine.handleTurn(callId, { text: 'Sale, ₹45, cash' });

    // Close DB before confirm to simulate real persistence failure
    db.close();
    const failed = engine.handleTurn(callId, { dtmf: '1' });
    assert.equal(failed.saveFailed, true);
    assert.equal(failed.state, 'RETRY_SAVE');
    assert.match(failed.reply, /not saved/i);
    assert.match(failed.reply, /retry/i);
  });

  it('supports complete voice conversation, NLU parsing, confirmations, and summaries in Telugu', () => {
    const { ledger, engine } = setupEngine();
    const vendorId = 'venkat-tiffin';
    const beforeSales = ledger.getPeriodSummary(vendorId, 'today').salesTotal;
    const beforeExp = ledger.getPeriodSummary(vendorId, 'today').expensesTotal;

    // 1. Start Telugu session
    const session = engine.startSession({ vendorId, initialLanguage: 'te-IN' });
    assert.equal(session.language, 'te-IN');
    assert.match(session.reply, /బోలి లెడ్జర్‌కి స్వాగతం/);

    // Pick Telugu explicitly via DTMF 4
    const tTurn = engine.handleTurn(session.callId, { dtmf: '4' });
    assert.equal(tTurn.language, 'te-IN');
    assert.match(tTurn.reply, /వ్యాపార వివరాలను నమోదు చేస్తుంది/);

    // 2. Telugu sale: "అమ్మకం ₹50 నగదు"
    const saleTurn = engine.handleTurn(session.callId, { text: 'అమ్మకం ₹50 నగదు' });
    assert.equal(saleTurn.state, 'CONFIRM_SAVE');
    assert.match(saleTurn.reply, /₹50.*నగదు.*అమ్మకం/);
    assert.match(saleTurn.reply, /సేవ్ చేయడానికి 1 నొక్కండి/);

    // Confirm via Telugu voice "సరే"
    const saleSaved = engine.handleTurn(session.callId, { text: 'సరే' });
    assert.equal(saleSaved.saved, true);
    assert.match(saleSaved.reply, new RegExp(`ఈరోజు మొత్తం అమ్మకాలు ₹${beforeSales + 50}`));
    assert.equal(ledger.getPeriodSummary(vendorId, 'today').salesTotal, beforeSales + 50);

    // 3. Telugu expense: "ఖర్చు కప్పుల కోసం ₹40"
    const expTurn = engine.handleTurn(session.callId, { text: 'ఖర్చు కప్పుల కోసం ₹40' });
    assert.equal(expTurn.state, 'CONFIRM_SAVE');
    assert.match(expTurn.reply, /₹40 ఖర్చు/);
    
    const expSaved = engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(expSaved.saved, true);
    assert.match(expSaved.reply, new RegExp(`ఈరోజు మొత్తం ఖర్చులు ₹${beforeExp + 40}`));

    // 4. Telugu weekly expense query: "ఈ వారం నా ఖర్చులు ఎంత?"
    const weekQuery = engine.handleTurn(session.callId, { text: 'ఈ వారం నా ఖర్చులు ఎంత?' });
    assert.match(weekQuery.reply, /ఈ వారం/);
    assert.match(weekQuery.reply, new RegExp(`₹${beforeExp + 40}`));

    // 5. Telugu stock purchase: "నేను 10 kg చక్కెర కొన్నాను"
    const stockTurn = engine.handleTurn(session.callId, { text: 'నేను 10 kg చక్కెర కొన్నాను' });
    assert.equal(stockTurn.state, 'CONFIRM_SAVE');
    assert.match(stockTurn.reply, /10 కిలోగ్రాములు/);
    engine.handleTurn(session.callId, { dtmf: '1' });
    const stockItem = ledger.findStockItem(vendorId, 'చక్కెర') || ledger.findStockItem(vendorId, 'Sugar');
    assert.ok(stockItem);
    assert.equal(stockItem.unit, 'kg');

    // 6. Telugu udhaar credit & repayment: "రాజుకి ₹100 అప్పు", "రాజు ₹30 చెల్లించాడు"
    const beforeUdhaar = ledger.getPeriodSummary(vendorId, 'today').udhaar.outstandingTotal;
    const udhaarAdd = engine.handleTurn(session.callId, { text: 'రాజుకి ₹100 అప్పు' });
    assert.equal(udhaarAdd.state, 'CONFIRM_SAVE');
    engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(ledger.getPeriodSummary(vendorId, 'today').udhaar.outstandingTotal, beforeUdhaar + 100);

    const udhaarRepay = engine.handleTurn(session.callId, { text: 'రాజు ₹30 చెల్లించాడు' });
    assert.equal(udhaarRepay.state, 'CONFIRM_SAVE');
    engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(ledger.getPeriodSummary(vendorId, 'today').udhaar.outstandingTotal, beforeUdhaar + 70);

    // 7. Telugu Debtor list query regression: "ఎవరు బాకీ ఉన్నారు?"
    const debtorQuery = engine.handleTurn(session.callId, { text: 'ఎవరు బాకీ ఉన్నారు?' });
    assert.equal(debtorQuery.state, 'POST_ACTION');
    // Must return list of debtors (రాజు owes ₹70), NOT "No udhaar balance found for ఎవరు"
    assert.doesNotMatch(debtorQuery.reply, /No udhaar balance found for/i);
    assert.match(debtorQuery.reply, /రాజు.*70/);

    // 8. Telugu end call: "పూర్తయింది"
    const endTurn = engine.handleTurn(session.callId, { text: 'పూర్తయింది' });
    assert.equal(endTurn.state, 'ENDED');
    assert.match(endTurn.reply, /బోలి లెడ్జర్ ఉపయోగించినందుకు ధన్యవాదాలు/);
    assert.equal(endTurn.listeningActive, false);
  });
});

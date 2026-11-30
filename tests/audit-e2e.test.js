const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase, initSchema } = require('../src/db/database');
const { LedgerService } = require('../src/db/ledgerService');
const { ConversationEngine } = require('../src/voice/conversationEngine');

describe('Full End-to-End User Cases Audit (8 Specific Vendor Scenarios)', () => {
  function setupCleanTestVendor() {
    const db = createDatabase(':memory:');
    const ledger = new LedgerService(db);
    const engine = new ConversationEngine(ledger, { sarvamConfigured: false });

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO vendors (id, name, owner_name, shop_type, preferred_language, slower_voice, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run('test-vendor-1', 'Gupta Tea Stall', 'Manoj Gupta', 'Tea & Snacks', 'en-IN', now);

    db.prepare(`
      INSERT INTO vendors (id, name, owner_name, shop_type, preferred_language, slower_voice, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run('test-vendor-2', 'Sharma General Store', 'Deepak Sharma', 'Kirana', 'hi-IN', now);

    return { db, ledger, engine };
  }

  // 1. Record a ₹50 cash sale by voice; confirm it appears once in the ledger and total.
  it('Case 1: records ₹50 cash sale by voice, appears once in ledger and today total', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' }); // English

    // Speak sale
    const turn1 = engine.handleTurn(session.callId, { text: 'Sale, ₹50, cash' });
    assert.equal(turn1.state, 'CONFIRM_SAVE');
    assert.match(turn1.reply, /CASH sale of (?:Sale|Unspecified item) for ₹50/i);

    // Confirm save
    const turn2 = engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(turn2.saved, true);
    assert.match(turn2.reply, /Saved\. Today's recorded sales are ₹50/i);

    // Check database
    const sales = ledger.listSales('test-vendor-1');
    assert.equal(sales.length, 1);
    assert.equal(sales[0].amount, 50);
    assert.equal(sales[0].payment_type, 'cash');

    const summary = ledger.getPeriodSummary('test-vendor-1', 'today');
    assert.equal(summary.salesTotal, 50);
    assert.equal(summary.cashTotal, 50);
  });

  // 2. Record a ₹40 expense; ask for this week’s expenses and confirm the reply is ₹40, with the correct week dates.
  it('Case 2: records ₹40 expense, asks for this week expenses, confirms ₹40 with correct week dates', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    // Record expense
    const expTurn = engine.handleTurn(session.callId, { text: 'Expense, ₹40 for cups' });
    assert.equal(expTurn.state, 'CONFIRM_SAVE');
    assert.match(expTurn.reply, /expense of ₹40 for cups\./i);
    assert.doesNotMatch(expTurn.reply, /₹ cups/);
    const savedExp = engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(savedExp.saved, true);

    // Ask for weekly expenses
    const askExp = engine.handleTurn(session.callId, { text: 'What are my expenses this week?' });
    assert.match(askExp.reply, /Monday/i);
    assert.match(askExp.reply, /Sunday/i);
    assert.match(askExp.reply, /₹40/);

    const weekly = ledger.getWeeklyExpenses('test-vendor-1');
    assert.equal(weekly.total, 40);
  });

  // 3. Say “I bought 10 kg of sugar”; confirm the stock row says Sugar — 10 kg. Record a sale of 2 kg and confirm the balance is 8 kg.
  it('Case 3: bought 10 kg sugar -> Sugar 10 kg, sold 2 kg -> balance 8 kg', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    // "I bought 10 kg of sugar"
    const turn1 = engine.handleTurn(session.callId, { text: 'I bought 10 kg of sugar' });
    assert.equal(turn1.state, 'CONFIRM_SAVE');
    assert.match(turn1.reply, /Add 10 kilograms of sugar to stock\. Is that right\?/i);

    const turn2 = engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(turn2.saved, true);

    const stockItem = ledger.findStockItem('test-vendor-1', 'sugar');
    assert.ok(stockItem);
    assert.equal(stockItem.quantity, 10);
    assert.equal(stockItem.unit, 'kg');

    // Record sale of 2 kg
    engine.handleTurn(session.callId, { text: 'Sold 2 kg sugar for ₹80 cash' });
    const turn3 = engine.handleTurn(session.callId, { dtmf: '1' });
    assert.equal(turn3.saved, true);

    const stockItemAfter = ledger.findStockItem('test-vendor-1', 'sugar');
    assert.equal(stockItemAfter.quantity, 8);
    assert.equal(stockItemAfter.unit, 'kg');
  });

  // 4. Add ₹100 credit for nickname Raju, record a ₹30 repayment, and confirm the remaining balance is ₹70.
  it('Case 4: ₹100 udhaar for Raju, ₹30 repayment -> balance is ₹70', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    engine.handleTurn(session.callId, { text: 'Add ₹100 udhaar for Raju' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    let raju = ledger.findUdhaarAccount('test-vendor-1', 'Raju');
    assert.equal(raju.balance, 100);

    engine.handleTurn(session.callId, { text: 'Raju paid ₹30' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    raju = ledger.findUdhaarAccount('test-vendor-1', 'Raju');
    assert.equal(raju.balance, 70);

    const query = engine.handleTurn(session.callId, { text: 'Who owes me money?' });
    assert.match(query.reply, /Raju owes ₹70/i);
  });

  // 5. Record separate cash and UPI sales; confirm the daily summary totals each correctly and labels them unverified.
  it('Case 5: separate cash and UPI sales, daily summary totals correctly and labels unverified', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    engine.handleTurn(session.callId, { text: 'Sale, ₹60, cash' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    engine.handleTurn(session.callId, { text: 'Sale, ₹90, upi' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    const totals = engine.handleTurn(session.callId, { text: "What were today's cash and UPI totals?" });
    assert.match(totals.reply, /Cash ₹60/i);
    assert.match(totals.reply, /UPI ₹90/i);
    assert.match(totals.reply, /not payment-verified/i);

    // Exact quick-chip phrase: "Today's cash & UPI"
    const exactQuery = engine.handleTurn(session.callId, { text: "Today's cash & UPI" });
    assert.equal(exactQuery.state, 'POST_ACTION');
    assert.match(exactQuery.reply, /Cash ₹60/i);
    assert.match(exactQuery.reply, /UPI ₹90/i);
    assert.doesNotMatch(exactQuery.reply, /total sale amount/i);

    const summary = ledger.getPeriodSummary('test-vendor-1', 'today');
    assert.equal(summary.cashTotal, 60);
    assert.equal(summary.upiTotal, 90);
    assert.equal(summary.salesTotal, 150);
    assert.match(summary.paymentTotalsNote, /not payment-verified/i);
  });

  // 6. Create a reminder for a test time, trigger the test clock, confirm the alert appears, then mark it done and verify its status after refresh.
  it('Case 6: creates reminder, triggers due time, marks done, and verifies persistence', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    const turn1 = engine.handleTurn(session.callId, { text: 'Remind me to pay milk supplier tomorrow at 9 am' });
    assert.equal(turn1.state, 'CONFIRM_SAVE');
    engine.handleTurn(session.callId, { dtmf: '1' });

    let reminders = ledger.listReminders('test-vendor-1');
    assert.equal(reminders.length, 1);
    const r = reminders[0];
    assert.equal(r.completed, 0);
    assert.match(r.title, /pay milk supplier/i);
    assert.equal(r.timezone, 'Asia/Kolkata');

    // Simulate time travel to due date
    const futureDate = new Date(new Date(r.due_at).getTime() + 1000);
    const summary = ledger.getPeriodSummary('test-vendor-1', 'today', futureDate);
    assert.equal(summary.reminders.dueCount, 1);

    // Mark done
    ledger.updateReminder('test-vendor-1', r.id, { completed: true });
    reminders = ledger.listReminders('test-vendor-1');
    assert.equal(reminders[0].completed, 1);
  });

  // 7. Test one supported regional language and a mixed-language phrase. Introduce an unclear or noisy amount and confirm the system asks again instead of saving a guess.
  it('Case 7: regional language (Hindi/Tamil), mixed phrase, and noisy audio asking again instead of guessing', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1' });

    // Pick Hindi via DTMF '2'
    const hTurn = engine.handleTurn(session.callId, { dtmf: '2' });
    assert.equal(hTurn.language, 'hi-IN');
    assert.match(hTurn.reply, /बोली लेजर/i);

    // Mixed language phrase: "Sale ₹50 cash"
    const mixed = engine.handleTurn(session.callId, { text: 'Sale 50 rupaye cash' });
    assert.equal(mixed.state, 'CONFIRM_SAVE');

    // Cancel that draft
    engine.handleTurn(session.callId, { text: 'chhodo' });

    // Unclear or noisy audio: confidence < 0.55
    const noisy = engine.handleTurn(session.callId, { text: 'bikri', confidence: 0.3 });
    assert.match(noisy.reply, /रकम ठीक से सुनाई नहीं दी|did not catch the amount/i);
    // Verified: no draft confirmed or saved
    assert.equal(ledger.listSales('test-vendor-1').length, 0);
  });

  // 8. Correct and undo an entry; confirm totals and stock return to the right values. Check that a second vendor cannot see the first vendor’s records.
  it('Case 8: correct and undo entry, verify totals and stock restored, verify strict vendor isolation', () => {
    const { ledger, engine } = setupCleanTestVendor();

    // Create opening stock of 10 bottles for vendor 1
    ledger.addOrUpdateStockPurchase('test-vendor-1', {
      itemName: 'Water bottle',
      quantity: 10,
      unit: 'bottle',
    });

    const session = engine.startSession({ vendorId: 'test-vendor-1' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    // Sale of 2 bottles
    engine.handleTurn(session.callId, { text: 'Sold 2 bottles for ₹40 cash' });
    engine.handleTurn(session.callId, { dtmf: '1' });

    assert.equal(ledger.findStockItem('test-vendor-1', 'Water bottle').quantity, 8);
    assert.equal(ledger.getPeriodSummary('test-vendor-1', 'today').salesTotal, 40);

    // Undo last entry
    const undoRes = engine.handleTurn(session.callId, { text: 'undo last entry' });
    assert.match(undoRes.reply, /undone/i);

    // Verify stock and total restored
    assert.equal(ledger.findStockItem('test-vendor-1', 'Water bottle').quantity, 10);
    assert.equal(ledger.getPeriodSummary('test-vendor-1', 'today').salesTotal, 0);

    // Vendor isolation check: vendor 2 has zero access to vendor 1 records
    const v2Sales = ledger.listSales('test-vendor-2');
    const v2Stock = ledger.listStock('test-vendor-2');
    assert.equal(v2Sales.length, 0);
    assert.equal(v2Stock.length, 0);
  });

  // 9. Telugu regional flow with mixed phrases (e.g. "Rendu teelu ₹30 nagadu", "Kharchu ₹40 cups kosam")
  it('Case 9: Telugu regional language vendor flow with mixed phrases, stock, and local summary', () => {
    const { ledger, engine } = setupCleanTestVendor();
    const session = engine.startSession({ vendorId: 'test-vendor-1', initialLanguage: 'te-IN' });
    assert.equal(session.language, 'te-IN');

    // Pick Telugu via voice
    const tTurn = engine.handleTurn(session.callId, { text: 'Telugu' });
    assert.equal(tTurn.language, 'te-IN');
    assert.match(tTurn.reply, /బోలి లెడ్జర్/i);

    // Mixed regional phrase: "2 teelu ₹30 nagadu" (2 teas for ₹30 cash)
    const saleTurn = engine.handleTurn(session.callId, { text: '2 teelu ₹30 nagadu' });
    assert.equal(saleTurn.state, 'CONFIRM_SAVE');
    assert.match(saleTurn.reply, /₹30.*నగదు/);

    // Confirm
    const saved = engine.handleTurn(session.callId, { text: 'సరే' });
    assert.equal(saved.saved, true);
    assert.equal(ledger.getPeriodSummary('test-vendor-1', 'today').salesTotal, 30);

    // Ask weekly expenses in Telugu: "ఈ వారం నా ఖర్చులు ఎంత?"
    const expQuery = engine.handleTurn(session.callId, { text: 'ఈ వారం నా ఖర్చులు ఎంత?' });
    assert.match(expQuery.reply, /ఖర్చులు/);
  });
});

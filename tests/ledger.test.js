const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase, seedDemoData } = require('../src/db/database');
const { LedgerService, LedgerError } = require('../src/db/ledgerService');

function setupLedger() {
  const db = createDatabase(':memory:');
  seedDemoData(db);
  return { db, ledger: new LedgerService(db) };
}

describe('Ledger Service CRUD, Isolation, Stock, Udhaar, Reports & Audit', () => {
  it('separates ledgers strictly by vendor', () => {
    const { ledger } = setupLedger();
    ledger.createSale('asha-tea', { item: 'Masala Chai', quantity: 2, amount: 40, paymentType: 'cash' });

    const ashaSales = ledger.listSales('asha-tea');
    const rameshSales = ledger.listSales('ramesh-kirana');
    assert.ok(ashaSales.some((s) => s.item === 'Masala Chai'));
    assert.ok(!rameshSales.some((s) => s.item === 'Masala Chai'));

    assert.throws(
      () => ledger.updateSale('ramesh-kirana', ashaSales[0].id, { amount: 999 }),
      (err) => err instanceof LedgerError && err.status === 404
    );
  });

  it('creates, edits, deletes, and totals sales and expenses with audit logs', () => {
    const { ledger } = setupLedger();
    const beforeSummary = ledger.getPeriodSummary('asha-tea', 'today');

    const { sale } = ledger.createSale('asha-tea', {
      item: 'Coffee',
      quantity: 3,
      amount: 75,
      paymentType: 'upi',
      source: 'voice_demo',
    });
    const afterCreate = ledger.getPeriodSummary('asha-tea', 'today');
    assert.equal(afterCreate.salesTotal, beforeSummary.salesTotal + 75);
    assert.equal(afterCreate.upiTotal, beforeSummary.upiTotal + 75);

    const updatedSale = ledger.updateSale('asha-tea', sale.id, { amount: 90, paymentType: 'cash' });
    assert.equal(updatedSale.amount, 90);
    assert.equal(updatedSale.payment_type, 'cash');

    ledger.deleteSale('asha-tea', sale.id);
    const afterDelete = ledger.getPeriodSummary('asha-tea', 'today');
    assert.equal(afterDelete.salesTotal, beforeSummary.salesTotal);

    const exp = ledger.createExpense('asha-tea', { amount: 40, item: 'Cups' });
    ledger.updateExpense('asha-tea', exp.id, { amount: 55 });
    const withExp = ledger.getPeriodSummary('asha-tea', 'today');
    assert.equal(withExp.expensesTotal, beforeSummary.expensesTotal + 55);
    ledger.deleteExpense('asha-tea', exp.id);

    const audits = ledger.listAuditLogs('asha-tea');
    assert.ok(audits.some((a) => a.entity_type === 'sale' && a.action === 'delete'));
    assert.ok(audits.some((a) => a.entity_type === 'expense' && a.action === 'update'));
  });

  it('increases and decreases stock, triggers low-stock warning, and blocks unconfirmed negative stock', () => {
    const { ledger } = setupLedger();
    const added = ledger.addOrUpdateStockPurchase('asha-tea', {
      itemName: 'Lemon',
      quantity: 10,
      unit: 'pcs',
      lowStockThreshold: 6,
    });
    assert.equal(added.quantity, 10);
    assert.equal(added.isLowStock, false);

    // Sale of 5 reduces stock to 5 (<= 6 threshold -> low stock warning)
    const { stockWarning } = ledger.createSale('asha-tea', {
      item: 'Lemon',
      quantity: 5,
      amount: 50,
      paymentType: 'cash',
    });
    assert.ok(stockWarning);
    assert.equal(stockWarning.remaining, 5);

    // Sale of 8 when 5 left -> throws NEGATIVE_STOCK_CONFIRMATION_REQUIRED
    assert.throws(
      () => ledger.createSale('asha-tea', { item: 'Lemon', quantity: 8, amount: 80, paymentType: 'cash' }),
      (err) => err instanceof LedgerError && err.code === 'NEGATIVE_STOCK_CONFIRMATION_REQUIRED'
    );

    // Confirming allowNegativeStock succeeds
    const { sale } = ledger.createSale('asha-tea', {
      item: 'Lemon',
      quantity: 8,
      amount: 80,
      paymentType: 'cash',
      allowNegativeStock: true,
    });
    assert.equal(sale.amount, 80);
    const item = ledger.findStockItem('asha-tea', 'Lemon');
    assert.equal(item.quantity, -3);
  });

  it('handles stock purchases and sales with separate product, numeric quantity, and unit, plus compatible conversion', () => {
    const { ledger } = setupLedger();
    // Case 3 requirement: "I bought 10 kg of sugar", confirm Sugar - 10 kg, sell 2 kg -> balance 8 kg
    const sugar = ledger.addOrUpdateStockPurchase('asha-tea', {
      itemName: 'Sugar',
      quantity: 10,
      unit: 'kg',
    });
    assert.equal(sugar.item_name, 'Sugar');
    assert.equal(sugar.quantity, 10);
    assert.equal(sugar.unit, 'kg');

    // Sell 2 kg
    ledger.createSale('asha-tea', {
      item: 'Sugar',
      quantity: 2,
      unit: 'kg',
      amount: 80,
      paymentType: 'cash',
    });
    const sugarAfterSale = ledger.findStockItem('asha-tea', 'Sugar');
    assert.equal(sugarAfterSale.quantity, 8);
    assert.equal(sugarAfterSale.unit, 'kg');

    // Compatible unit sale: sell 500 g -> converts to 0.5 kg -> remaining 7.5 kg
    ledger.createSale('asha-tea', {
      item: 'Sugar',
      quantity: 500,
      unit: 'g',
      amount: 25,
      paymentType: 'cash',
    });
    const sugarAfterGrams = ledger.findStockItem('asha-tea', 'Sugar');
    assert.equal(sugarAfterGrams.quantity, 7.5);

    // Incompatible unit check: selling pieces of sugar should reject
    assert.throws(
      () =>
        ledger.createSale('asha-tea', {
          item: 'Sugar',
          quantity: 2,
          unit: 'piece',
          amount: 50,
          paymentType: 'cash',
        }),
      (err) => err instanceof LedgerError && err.code === 'INCOMPATIBLE_UNITS'
    );
  });

  it('queries weekly expenses strictly within local calendar week (Monday to Sunday) with start and end dates', () => {
    const { ledger } = setupLedger();
    const now = new Date();
    // Record ₹40 expense
    ledger.createExpense('asha-tea', {
      amount: 40,
      item: 'Paper cups',
      category: 'supplies',
      createdAt: now.toISOString(),
    });

    const weekly = ledger.getWeeklyExpenses('asha-tea', now);
    assert.ok(weekly.total >= 40);
    assert.ok(weekly.startDateDisplay);
    assert.ok(weekly.endDateDisplay);
    assert.equal(weekly.timeZone, 'Asia/Kolkata');
    assert.ok(weekly.categoryBreakdown.supplies >= 40);
  });

  it('tracks udhaar credit, repayments, edits, and deletions', () => {
    const { ledger } = setupLedger();
    const { account } = ledger.recordUdhaar('asha-tea', {
      nickname: 'Kiran',
      txType: 'credit',
      amount: 100,
    });
    assert.equal(account.balance, 100);

    const repay = ledger.recordUdhaar('asha-tea', {
      nickname: 'Kiran',
      txType: 'repayment',
      amount: 40,
    });
    assert.equal(repay.account.balance, 60);

    ledger.updateUdhaarAccount('asha-tea', account.id, { balance: 50 });
    assert.equal(ledger.findUdhaarAccount('asha-tea', 'Kiran').balance, 50);

    ledger.deleteUdhaarAccount('asha-tea', account.id);
    assert.equal(ledger.findUdhaarAccount('asha-tea', 'Kiran'), null);
  });

  it('creates, updates, completes, and deletes reminders', () => {
    const { ledger } = setupLedger();
    const rem = ledger.createReminder('asha-tea', {
      title: 'Buy sugar',
      category: 'restock',
      dueAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    });
    assert.equal(rem.completed, 0);

    const done = ledger.updateReminder('asha-tea', rem.id, { completed: true, title: 'Buy 5kg sugar' });
    assert.equal(done.completed, 1);
    assert.equal(done.title, 'Buy 5kg sugar');

    ledger.deleteReminder('asha-tea', rem.id);
    assert.ok(!ledger.listReminders('asha-tea').some((r) => r.id === rem.id));
  });

  it('never calls sales minus expenses profit and computes estimated profit only when COGS is known', () => {
    const { db } = setupLedger();
    const ledger = new LedgerService(db);
    // Use clean vendor for exact math
    db.prepare("INSERT INTO vendors (id, name, owner_name, shop_type, created_at) VALUES ('clean-v', 'Clean', 'Owner', 'Tea', ?)").run(
      new Date().toISOString()
    );
    ledger.createSale('clean-v', { item: 'Tea', quantity: 2, amount: 30, paymentType: 'cash' }); // no unit_cost
    ledger.createExpense('clean-v', { amount: 10, item: 'Milk' });

    const repNoCost = ledger.getPeriodSummary('clean-v', 'today');
    assert.equal(repNoCost.salesTotal, 30);
    assert.equal(repNoCost.expensesTotal, 10);
    assert.equal(repNoCost.estimatedProfit, null);
    assert.match(repNoCost.paymentTotalsNote, /not payment-verified/i);

    // Add a sale with known unit_cost: 2 bottles @ ₹12 cost, sold for ₹40 -> estimate ₹16
    ledger.createSale('clean-v', { item: 'Bottle', quantity: 2, amount: 40, unitCost: 12, paymentType: 'upi' });
    const repWithCost = ledger.getPeriodSummary('clean-v', 'today');
    assert.ok(repWithCost.estimatedProfit);
    assert.equal(repWithCost.estimatedProfit.isEstimate, true);
    assert.equal(repWithCost.estimatedProfit.amount, 16);
    assert.equal(repWithCost.estimatedProfit.coveredSalesCount, 1);
  });
});

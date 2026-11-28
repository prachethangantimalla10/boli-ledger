const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createDatabase(databasePath = ':memory:') {
  if (databasePath !== ':memory:') {
    const dir = path.dirname(databasePath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(databasePath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (databasePath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  initSchema(db);
  migrateSchema(db);
  return db;
}

function migrateSchema(db) {
  // Safely ensure new columns exist without breaking existing databases
  try {
    const tableInfo = db.prepare('PRAGMA table_info(sales)').all();
    const hasUnit = tableInfo.some((col) => col.name === 'unit');
    if (!hasUnit) {
      db.exec("ALTER TABLE sales ADD COLUMN unit TEXT DEFAULT 'pcs';");
    }

    const remInfo = db.prepare('PRAGMA table_info(reminders)').all();
    const hasTz = remInfo.some((col) => col.name === 'timezone');
    if (!hasTz) {
      db.exec("ALTER TABLE reminders ADD COLUMN timezone TEXT DEFAULT 'Asia/Kolkata';");
    }
  } catch {
    // Column might already exist
  }
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      shop_type TEXT NOT NULL,
      preferred_language TEXT NOT NULL DEFAULT 'en-IN',
      slower_voice INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      item TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1,
      unit TEXT DEFAULT 'pcs',
      amount REAL NOT NULL,
      unit_cost REAL,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('cash', 'upi', 'other')),
      notes TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      item TEXT NOT NULL DEFAULT 'General expense',
      category TEXT NOT NULL DEFAULT 'supplies',
      notes TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      aliases TEXT DEFAULT '',
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      low_stock_threshold REAL NOT NULL DEFAULT 5,
      unit_cost REAL,
      updated_at TEXT NOT NULL,
      UNIQUE(vendor_id, item_name)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      stock_item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      delta REAL NOT NULL,
      reason TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS udhaar_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      nickname TEXT NOT NULL,
      balance REAL NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(vendor_id, nickname)
    );

    CREATE TABLE IF NOT EXISTS udhaar_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      account_id INTEGER NOT NULL REFERENCES udhaar_accounts(id) ON DELETE CASCADE,
      nickname TEXT NOT NULL,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('credit', 'repayment')),
      amount REAL NOT NULL,
      note TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'restock',
      due_at TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      completed INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      source TEXT NOT NULL DEFAULT 'web_ui',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sales_vendor_date ON sales(vendor_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_expenses_vendor_date ON expenses(vendor_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_stock_vendor ON stock_items(vendor_id);
    CREATE INDEX IF NOT EXISTS idx_udhaar_vendor ON udhaar_accounts(vendor_id);
    CREATE INDEX IF NOT EXISTS idx_reminders_vendor ON reminders(vendor_id, due_at);
    CREATE INDEX IF NOT EXISTS idx_audit_vendor ON audit_logs(vendor_id, created_at);
  `);
}

function isoHoursAgo(now, hoursAgo) {
  return new Date(now.getTime() - hoursAgo * 3600 * 1000).toISOString();
}

function isoDaysAgo(now, daysAgo, hour = 11) {
  const d = new Date(now.getTime() - daysAgo * 24 * 3600 * 1000);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
}

function isoTomorrowMorning(now) {
  const d = new Date(now.getTime() + 24 * 3600 * 1000);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

function seedDemoData(db, now = new Date()) {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM vendors').get();
  if (countRow.count > 0) return;

  const insertVendor = db.prepare(`
    INSERT INTO vendors (id, name, owner_name, shop_type, preferred_language, slower_voice, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const created = now.toISOString();
  insertVendor.run('asha-tea', 'Asha Tea & Snacks', 'Asha Devi', 'Tea & Snack Stall', 'en-IN', 0, created);
  insertVendor.run('ramesh-kirana', 'Ramesh Kirana Store', 'Ramesh Kumar', 'Neighborhood Grocery', 'hi-IN', 0, created);
  insertVendor.run('venkat-tiffin', 'Venkat Tiffin Center', 'Venkatesh Rao', 'Tiffin & Breakfast Stall', 'te-IN', 0, created);

  // --- Seed Asha Tea & Snacks ---
  const insertStock = db.prepare(`
    INSERT INTO stock_items (vendor_id, item_name, aliases, quantity, unit, low_stock_threshold, unit_cost, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMove = db.prepare(`
    INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at)
    VALUES (?, ?, ?, ?, ?, 'demo_seed', ?)
  `);

  const ashaBottles = insertStock.run(
    'asha-tea', 'Water bottle', 'water,bottles,water bottles,paani', 18, 'bottles', 8, 12, isoHoursAgo(now, 4)
  ).lastInsertRowid;
  insertMove.run('asha-tea', ashaBottles, 'Water bottle', 18, 'Opening demo stock', isoDaysAgo(now, 2, 8));

  const ashaCups = insertStock.run(
    'asha-tea', 'Paper cup', 'cups,paper cups,cup', 14, 'packs', 15, 25, isoHoursAgo(now, 3)
  ).lastInsertRowid;
  insertMove.run('asha-tea', ashaCups, 'Paper cup', 14, 'Low stock warning demo', isoDaysAgo(now, 1, 9));

  const ashaSamosa = insertStock.run(
    'asha-tea', 'Samosa', 'samosas,samosa', 24, 'pcs', 10, null, isoHoursAgo(now, 2)
  ).lastInsertRowid;
  insertMove.run('asha-tea', ashaSamosa, 'Samosa', 24, 'Morning batch', isoHoursAgo(now, 4));

  const insertSale = db.prepare(`
    INSERT INTO sales (vendor_id, item, quantity, amount, unit_cost, payment_type, notes, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const t1 = isoHoursAgo(now, 3);
  const t2 = isoHoursAgo(now, 1);
  const tWeek = isoDaysAgo(now, 2, 16);
  insertSale.run('asha-tea', 'Tea', 4, 60, null, 'cash', 'Morning customers', 'voice_demo', t1, t1);
  insertSale.run('asha-tea', 'Water bottle', 2, 40, 12, 'upi', 'Auto-updated stock', 'voice_demo', t2, t2);
  insertSale.run('asha-tea', 'Bun maska & tea', 6, 180, null, 'cash', 'Evening rush', 'voice_demo', tWeek, tWeek);

  const insertExpense = db.prepare(`
    INSERT INTO expenses (vendor_id, amount, item, category, notes, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertExpense.run('asha-tea', 120, 'Milk & ginger', 'ingredients', 'Morning supply', 'voice_demo', isoHoursAgo(now, 5), isoHoursAgo(now, 5));
  insertExpense.run('asha-tea', 85, 'Cooking gas share', 'utilities', 'Daily estimate', 'web_ui', isoDaysAgo(now, 2, 10), isoDaysAgo(now, 2, 10));

  const insertUdhaarAcc = db.prepare(`
    INSERT INTO udhaar_accounts (vendor_id, nickname, balance, note, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertUdhaarTx = db.prepare(`
    INSERT INTO udhaar_transactions (vendor_id, account_id, nickname, tx_type, amount, note, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const rajuId = insertUdhaarAcc.run('asha-tea', 'Raju', 120, 'Auto-rickshaw stand regular', isoDaysAgo(now, 1, 14)).lastInsertRowid;
  insertUdhaarTx.run('asha-tea', rajuId, 'Raju', 'credit', 120, 'Tea & snacks', 'voice_demo', isoDaysAgo(now, 1, 14));

  const meenaId = insertUdhaarAcc.run('asha-tea', 'Meena Didi', 65, 'Tailoring shop nearby', isoHoursAgo(now, 6)).lastInsertRowid;
  insertUdhaarTx.run('asha-tea', meenaId, 'Meena Didi', 'credit', 100, 'Morning snacks', 'web_ui', isoDaysAgo(now, 3, 11));
  insertUdhaarTx.run('asha-tea', meenaId, 'Meena Didi', 'repayment', 35, 'Partial cash payment', 'voice_demo', isoHoursAgo(now, 6));

  const insertReminder = db.prepare(`
    INSERT INTO reminders (vendor_id, title, category, due_at, completed, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertReminder.run('asha-tea', 'Buy paper cups from wholesale market', 'restock', isoTomorrowMorning(now), 0, 'voice_demo', created, created);
  insertReminder.run('asha-tea', 'Pay milk supplier (₹600)', 'supplier', isoHoursAgo(now, -2), 0, 'web_ui', created, created);

  // --- Seed Ramesh Kirana Store (strictly separate vendor!) ---
  const rameshRice = insertStock.run(
    'ramesh-kirana', 'Rice bag 1kg', 'rice,chawal', 12, 'bags', 5, 52, isoHoursAgo(now, 4)
  ).lastInsertRowid;
  insertMove.run('ramesh-kirana', rameshRice, 'Rice bag 1kg', 12, 'Opening demo stock', isoDaysAgo(now, 1, 9));

  insertSale.run('ramesh-kirana', 'Rice bag 1kg', 2, 140, 52, 'upi', 'Counter sale', 'voice_demo', isoHoursAgo(now, 2), isoHoursAgo(now, 2));
  insertExpense.run('ramesh-kirana', 250, 'Shop electricity bill', 'bills', '', 'web_ui', isoDaysAgo(now, 1, 12), isoDaysAgo(now, 1, 12));

  const sunitaId = insertUdhaarAcc.run('ramesh-kirana', 'Sunita', 240, 'Neighbor block B', isoHoursAgo(now, 5)).lastInsertRowid;
  insertUdhaarTx.run('ramesh-kirana', sunitaId, 'Sunita', 'credit', 240, 'Monthly groceries', 'voice_demo', isoHoursAgo(now, 5));
  insertReminder.run('ramesh-kirana', 'Restock cooking oil pouches', 'restock', isoTomorrowMorning(now), 0, 'web_ui', created, created);

  // --- Seed Venkat Tiffin Center (Telugu shop profile) ---
  const vIdli = insertStock.run('venkat-tiffin', 'Idli plate', 'idli,idlis,tiffin', 35, 'pcs', 10, null, isoHoursAgo(now, 3)).lastInsertRowid;
  insertMove.run('venkat-tiffin', vIdli, 'Idli plate', 35, 'Morning fresh batch', isoHoursAgo(now, 4));
  const vCoffee = insertStock.run('venkat-tiffin', 'Filter coffee', 'coffee,filter coffee', 50, 'cups', 15, null, isoHoursAgo(now, 3)).lastInsertRowid;
  insertMove.run('venkat-tiffin', vCoffee, 'Filter coffee', 50, 'Fresh brew', isoHoursAgo(now, 4));
  const vSugar = insertStock.run('venkat-tiffin', 'Sugar', 'sugar,chakkera', 12, 'kg', 5, 42, isoDaysAgo(now, 1, 10)).lastInsertRowid;
  insertMove.run('venkat-tiffin', vSugar, 'Sugar', 12, 'Stock purchase', isoDaysAgo(now, 1, 10));

  insertSale.run('venkat-tiffin', 'Masala Dosa', 2, 70, null, 'cash', 'Morning tiffin', 'voice_demo', isoHoursAgo(now, 2), isoHoursAgo(now, 2));
  insertSale.run('venkat-tiffin', 'Filter coffee', 3, 45, null, 'upi', 'Counter orders', 'voice_demo', isoHoursAgo(now, 1), isoHoursAgo(now, 1));
  insertExpense.run('venkat-tiffin', 90, 'Milk packets', 'ingredients', 'Daily supply', 'voice_demo', isoHoursAgo(now, 4), isoHoursAgo(now, 4));

  const srinivasId = insertUdhaarAcc.run('venkat-tiffin', 'Srinivas', 150, 'Office regular customer', isoHoursAgo(now, 6)).lastInsertRowid;
  insertUdhaarTx.run('venkat-tiffin', srinivasId, 'Srinivas', 'credit', 150, 'Tiffin & coffee credit', 'voice_demo', isoHoursAgo(now, 6));
  insertReminder.run('venkat-tiffin', 'Buy sambar onions tomorrow morning', 'supplies', isoTomorrowMorning(now), 0, 'voice_demo', created, created);

  // Seed one initial audit entry so History page immediately shows how audit logs look
  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (vendor_id, entity_type, entity_id, action, summary, before_json, after_json, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAudit.run(
    'asha-tea',
    'sale',
    2,
    'create',
    'Recorded UPI sale: 2 Water bottle for ₹40',
    null,
    JSON.stringify({ item: 'Water bottle', quantity: 2, amount: 40, paymentType: 'upi' }),
    'voice_demo',
    t2
  );
}

function resetDemoData(db, now = new Date()) {
  db.exec(`
    DELETE FROM audit_logs;
    DELETE FROM reminders;
    DELETE FROM udhaar_transactions;
    DELETE FROM udhaar_accounts;
    DELETE FROM stock_movements;
    DELETE FROM stock_items;
    DELETE FROM expenses;
    DELETE FROM sales;
    DELETE FROM vendors;
  `);
  seedDemoData(db, now);
}

module.exports = {
  createDatabase,
  initSchema,
  seedDemoData,
  resetDemoData,
};

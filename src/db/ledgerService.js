const {
  normalizeUnit,
  areUnitsCompatible,
  convertUnitQuantity,
} = require('../voice/units');

function normalizeItemName(text) {
  return String(text || '').trim().toLowerCase();
}

function singularize(word) {
  const w = normalizeItemName(word);
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('es') && w.length > 3) return w.slice(0, -2);
  if (w.endsWith('s') && w.length > 2) return w.slice(0, -1);
  return w;
}

class LedgerError extends Error {
  constructor(message, code = 'LEDGER_ERROR', status = 400, details = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

class LedgerService {
  constructor(db) {
    this.db = db;
  }

  listVendors() {
    return this.db.prepare('SELECT * FROM vendors ORDER BY created_at ASC').all();
  }

  getVendor(vendorId) {
    const vendor = this.db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendorId);
    if (!vendor) {
      throw new LedgerError(`Vendor "${vendorId}" not found.`, 'VENDOR_NOT_FOUND', 404);
    }
    return vendor;
  }

  updateVendorSettings(vendorId, { preferredLanguage, slowerVoice }) {
    const vendor = this.getVendor(vendorId);
    const nextLang = preferredLanguage ?? vendor.preferred_language;
    const nextSlower = typeof slowerVoice === 'boolean' ? (slowerVoice ? 1 : 0) : vendor.slower_voice;
    this.db.prepare('UPDATE vendors SET preferred_language = ?, slower_voice = ? WHERE id = ?').run(
      nextLang,
      nextSlower,
      vendorId
    );
    return this.getVendor(vendorId);
  }

  logAudit(vendorId, entityType, entityId, action, summary, beforeObj, afterObj, source = 'web_ui') {
    this.db.prepare(`
      INSERT INTO audit_logs (vendor_id, entity_type, entity_id, action, summary, before_json, after_json, source, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      vendorId,
      entityType,
      entityId ?? null,
      action,
      summary,
      beforeObj ? JSON.stringify(beforeObj) : null,
      afterObj ? JSON.stringify(afterObj) : null,
      source,
      new Date().toISOString()
    );
  }

  listAuditLogs(vendorId, limit = 40) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM audit_logs WHERE vendor_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(vendorId, limit);
  }

  // --- Stock helpers ---
  findStockItem(vendorId, queryName) {
    const q = normalizeItemName(queryName);
    if (!q) return null;
    const qSing = singularize(q);
    const items = this.db.prepare('SELECT * FROM stock_items WHERE vendor_id = ?').all(vendorId);

    for (const item of items) {
      const itemNorm = normalizeItemName(item.item_name);
      if (itemNorm === q || singularize(itemNorm) === qSing) return item;
      const aliases = String(item.aliases || '')
        .split(',')
        .map((a) => normalizeItemName(a))
        .filter(Boolean);
      if (aliases.some((a) => a === q || singularize(a) === qSing)) {
        return item;
      }
    }

    // Partial word match as fallback (e.g. "bottles" -> "Water bottle")
    for (const item of items) {
      const itemNorm = normalizeItemName(item.item_name);
      if (itemNorm.includes(qSing) || qSing.includes(singularize(itemNorm))) {
        return item;
      }
    }
    return null;
  }

  listStock(vendorId) {
    this.getVendor(vendorId);
    const items = this.db
      .prepare('SELECT * FROM stock_items WHERE vendor_id = ? ORDER BY item_name ASC')
      .all(vendorId);
    return items.map((item) => ({
      ...item,
      isLowStock: Number(item.quantity) <= Number(item.low_stock_threshold),
    }));
  }

  listStockMovements(vendorId, limit = 30) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM stock_movements WHERE vendor_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(vendorId, limit);
  }

  addOrUpdateStockPurchase(vendorId, payload) {
    this.getVendor(vendorId);
    const rawName = String(payload.itemName || '').trim();
    if (!rawName) throw new LedgerError('Stock item name is required.', 'MISSING_ITEM');
    const itemName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    const quantity = Number(payload.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new LedgerError('Purchase quantity must be greater than zero.', 'INVALID_QUANTITY');
    }

    const now = new Date().toISOString();
    const unit = String(payload.unit || 'pcs').trim() || 'pcs';
    const threshold =
      payload.lowStockThreshold !== undefined && payload.lowStockThreshold !== null && payload.lowStockThreshold !== ''
        ? Number(payload.lowStockThreshold)
        : 5;
    const unitCost =
      payload.unitCost !== undefined && payload.unitCost !== null && payload.unitCost !== ''
        ? Number(payload.unitCost)
        : null;
    const source = payload.source || 'web_ui';

    const existing = this.findStockItem(vendorId, itemName);
    let stockRow;

    if (existing) {
      let addQty = quantity;
      if (payload.unit && existing.unit && normalizeUnit(payload.unit) !== normalizeUnit(existing.unit)) {
        if (!areUnitsCompatible(payload.unit, existing.unit)) {
          throw new LedgerError(
            `Cannot add ${quantity} ${payload.unit} to stock tracked in ${existing.unit}. Units are incompatible.`,
            'INCOMPATIBLE_UNITS',
            400
          );
        }
        const converted = convertUnitQuantity(quantity, payload.unit, existing.unit);
        if (converted === null) {
          throw new LedgerError(`Cannot convert ${payload.unit} to ${existing.unit}.`, 'INCOMPATIBLE_UNITS', 400);
        }
        addQty = converted;
      }

      const nextQty = Number(existing.quantity) + addQty;
      const nextCost = unitCost !== null && Number.isFinite(unitCost) ? unitCost : existing.unit_cost;
      const nextThresh =
        payload.lowStockThreshold !== undefined && payload.lowStockThreshold !== null && payload.lowStockThreshold !== ''
          ? threshold
          : existing.low_stock_threshold;
      this.db
        .prepare('UPDATE stock_items SET quantity = ?, unit_cost = ?, low_stock_threshold = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
        .run(nextQty, nextCost, nextThresh, now, existing.id, vendorId);
      stockRow = this.db.prepare('SELECT * FROM stock_items WHERE id = ?').get(existing.id);
      this.db
        .prepare('INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(vendorId, existing.id, existing.item_name, addQty, payload.reason || 'Stock purchase', source, now);
      this.logAudit(
        vendorId,
        'stock',
        existing.id,
        'update',
        `Added ${quantity} ${payload.unit || existing.unit} of ${existing.item_name} (now ${nextQty} ${existing.unit})`,
        existing,
        stockRow,
        source
      );
    } else {
      const res = this.db
        .prepare(`
          INSERT INTO stock_items (vendor_id, item_name, aliases, quantity, unit, low_stock_threshold, unit_cost, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(vendorId, itemName, payload.aliases || '', quantity, unit, threshold, unitCost, now);
      stockRow = this.db.prepare('SELECT * FROM stock_items WHERE id = ?').get(res.lastInsertRowid);
      this.db
        .prepare('INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(vendorId, stockRow.id, stockRow.item_name, quantity, payload.reason || 'Stock purchase', source, now);
      this.logAudit(
        vendorId,
        'stock',
        stockRow.id,
        'create',
        `Created stock item ${stockRow.item_name} with ${quantity} ${unit}`,
        null,
        stockRow,
        source
      );
    }

    return {
      ...stockRow,
      isLowStock: Number(stockRow.quantity) <= Number(stockRow.low_stock_threshold),
    };
  }

  updateStockItem(vendorId, stockId, updates, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM stock_items WHERE id = ? AND vendor_id = ?').get(stockId, vendorId);
    if (!existing) throw new LedgerError('Stock item not found for this vendor.', 'STOCK_NOT_FOUND', 404);

    const nextQty = updates.quantity !== undefined ? Number(updates.quantity) : Number(existing.quantity);
    if (!Number.isFinite(nextQty)) throw new LedgerError('Invalid stock quantity.', 'INVALID_QUANTITY');
    if (nextQty < 0 && !updates.allowNegative) {
      throw new LedgerError(
        `Stock for ${existing.item_name} would go below zero (${nextQty}). Confirm before allowing negative stock.`,
        'NEGATIVE_STOCK_CONFIRMATION_REQUIRED',
        409,
        { itemName: existing.item_name, currentQuantity: existing.quantity, projectedQuantity: nextQty }
      );
    }

    const nextName = updates.itemName !== undefined ? String(updates.itemName).trim() : existing.item_name;
    const nextUnit = updates.unit !== undefined ? String(updates.unit).trim() : existing.unit;
    const nextThreshold =
      updates.lowStockThreshold !== undefined ? Number(updates.lowStockThreshold) : Number(existing.low_stock_threshold);
    const nextUnitCost =
      updates.unitCost !== undefined
        ? updates.unitCost === null || updates.unitCost === ''
          ? null
          : Number(updates.unitCost)
        : existing.unit_cost;

    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE stock_items
        SET item_name = ?, quantity = ?, unit = ?, low_stock_threshold = ?, unit_cost = ?, updated_at = ?
        WHERE id = ? AND vendor_id = ?
      `)
      .run(nextName, nextQty, nextUnit, nextThreshold, nextUnitCost, now, stockId, vendorId);

    const updated = this.db.prepare('SELECT * FROM stock_items WHERE id = ?').get(stockId);
    const delta = nextQty - Number(existing.quantity);
    if (delta !== 0) {
      this.db
        .prepare('INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(vendorId, stockId, updated.item_name, delta, updates.reason || 'Manual stock adjustment', source, now);
    }
    this.logAudit(
      vendorId,
      'stock',
      stockId,
      'update',
      `Updated stock ${updated.item_name}: qty ${updated.quantity} ${updated.unit}, alert <= ${updated.low_stock_threshold}`,
      existing,
      updated,
      source
    );
    return {
      ...updated,
      isLowStock: Number(updated.quantity) <= Number(updated.low_stock_threshold),
    };
  }

  deleteStockItem(vendorId, stockId, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM stock_items WHERE id = ? AND vendor_id = ?').get(stockId, vendorId);
    if (!existing) throw new LedgerError('Stock item not found for this vendor.', 'STOCK_NOT_FOUND', 404);
    this.db.prepare('DELETE FROM stock_items WHERE id = ? AND vendor_id = ?').run(stockId, vendorId);
    this.logAudit(vendorId, 'stock', stockId, 'delete', `Deleted stock item ${existing.item_name}`, existing, null, source);
    return { deleted: true, id: stockId };
  }

  // --- Sales CRUD ---
  listSales(vendorId, { limit = 50 } = {}) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM sales WHERE vendor_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(vendorId, limit);
  }

  createSale(vendorId, payload) {
    this.getVendor(vendorId);
    const item = String(payload.item || 'General sale').trim() || 'General sale';
    const quantity = payload.quantity !== undefined && payload.quantity !== null ? Number(payload.quantity) : 1;
    const amount = Number(payload.amount);
    const paymentType = String(payload.paymentType || '').toLowerCase();
    const allowNegativeStock = Boolean(payload.allowNegativeStock);
    const source = payload.source || 'web_ui';

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new LedgerError('Sale amount must be greater than ₹0.', 'INVALID_AMOUNT');
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new LedgerError('Sale quantity must be greater than 0.', 'INVALID_QUANTITY');
    }
    if (!['cash', 'upi', 'other'].includes(paymentType)) {
      throw new LedgerError('Payment type must be cash, upi, or other.', 'MISSING_PAYMENT_TYPE');
    }

    const now = payload.createdAt || new Date().toISOString();
    const stockMatch = this.findStockItem(vendorId, item);
    let stockWarning = null;
    let deductQty = quantity;

    if (stockMatch) {
      if (payload.unit && stockMatch.unit && normalizeUnit(payload.unit) !== normalizeUnit(stockMatch.unit)) {
        if (!areUnitsCompatible(payload.unit, stockMatch.unit)) {
          throw new LedgerError(
            `Cannot sell ${quantity} ${payload.unit} from stock tracked in ${stockMatch.unit}. Incompatible units.`,
            'INCOMPATIBLE_UNITS',
            400
          );
        }
        const converted = convertUnitQuantity(quantity, payload.unit, stockMatch.unit);
        if (converted === null) {
          throw new LedgerError(`Cannot convert ${payload.unit} to ${stockMatch.unit}.`, 'INCOMPATIBLE_UNITS', 400);
        }
        deductQty = converted;
      }

      const projected = Number(stockMatch.quantity) - deductQty;
      if (projected < 0 && !allowNegativeStock) {
        throw new LedgerError(
          `Only ${stockMatch.quantity} ${stockMatch.unit} of ${stockMatch.item_name} left. Selling ${deductQty} ${stockMatch.unit} would make stock ${projected}. Confirm before allowing negative stock.`,
          'NEGATIVE_STOCK_CONFIRMATION_REQUIRED',
          409,
          {
            stockItemId: stockMatch.id,
            itemName: stockMatch.item_name,
            currentQuantity: stockMatch.quantity,
            requestedQuantity: deductQty,
            projectedQuantity: projected,
            unit: stockMatch.unit,
          }
        );
      }
    }

    const explicitUnitCost =
      payload.unitCost !== undefined && payload.unitCost !== null && payload.unitCost !== ''
        ? Number(payload.unitCost)
        : stockMatch && stockMatch.unit_cost !== null
          ? Number(stockMatch.unit_cost)
          : null;

    const runTx = () => {
      const saleUnit = payload.unit ? normalizeUnit(payload.unit) : stockMatch ? stockMatch.unit : 'pcs';
      const res = this.db
        .prepare(`
          INSERT INTO sales (vendor_id, item, quantity, unit, amount, unit_cost, payment_type, notes, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          vendorId,
          item,
          quantity,
          saleUnit,
          amount,
          explicitUnitCost,
          paymentType,
          String(payload.notes || ''),
          source,
          now,
          now
        );
      const sale = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(res.lastInsertRowid);

      if (stockMatch) {
        const nextQty = Number(stockMatch.quantity) - deductQty;
        this.db
          .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
          .run(nextQty, now, stockMatch.id, vendorId);
        this.db
          .prepare('INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(vendorId, stockMatch.id, stockMatch.item_name, -deductQty, `Sale #${sale.id}`, source, now);

        if (nextQty <= Number(stockMatch.low_stock_threshold)) {
          stockWarning = {
            itemName: stockMatch.item_name,
            remaining: nextQty,
            unit: stockMatch.unit,
            threshold: stockMatch.low_stock_threshold,
          };
        }
      }

      this.logAudit(
        vendorId,
        'sale',
        sale.id,
        'create',
        `Recorded ${paymentType.toUpperCase()} sale: ${quantity} ${saleUnit} of ${item} for ₹${amount}`,
        null,
        sale,
        source
      );
      return { sale, stockWarning };
    };

    this.db.exec('BEGIN');
    try {
      const result = runTx();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateSale(vendorId, saleId, updates, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM sales WHERE id = ? AND vendor_id = ?').get(saleId, vendorId);
    if (!existing) throw new LedgerError('Sale not found for this vendor.', 'SALE_NOT_FOUND', 404);

    const item = updates.item !== undefined ? String(updates.item).trim() || existing.item : existing.item;
    const quantity = updates.quantity !== undefined ? Number(updates.quantity) : Number(existing.quantity);
    const amount = updates.amount !== undefined ? Number(updates.amount) : Number(existing.amount);
    const paymentType = updates.paymentType !== undefined ? String(updates.paymentType).toLowerCase() : existing.payment_type;
    const notes = updates.notes !== undefined ? String(updates.notes) : existing.notes;
    const unitCost =
      updates.unitCost !== undefined
        ? updates.unitCost === null || updates.unitCost === ''
          ? null
          : Number(updates.unitCost)
        : existing.unit_cost;

    if (!Number.isFinite(amount) || amount <= 0) throw new LedgerError('Amount must be greater than ₹0.', 'INVALID_AMOUNT');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new LedgerError('Quantity must be greater than 0.', 'INVALID_QUANTITY');
    if (!['cash', 'upi', 'other'].includes(paymentType)) throw new LedgerError('Invalid payment type.', 'INVALID_PAYMENT_TYPE');

    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE sales SET item = ?, quantity = ?, amount = ?, unit_cost = ?, payment_type = ?, notes = ?, updated_at = ?
        WHERE id = ? AND vendor_id = ?
      `)
      .run(item, quantity, amount, unitCost, paymentType, notes, now, saleId, vendorId);

    const updated = this.db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    this.logAudit(
      vendorId,
      'sale',
      saleId,
      'update',
      `Updated sale #${saleId}: ${quantity} ${item} for ₹${amount} (${paymentType})`,
      existing,
      updated,
      source
    );
    return updated;
  }

  deleteSale(vendorId, saleId, { source = 'web_ui', restoreStock = true, actionType = 'delete' } = {}) {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM sales WHERE id = ? AND vendor_id = ?').get(saleId, vendorId);
    if (!existing) throw new LedgerError('Sale not found for this vendor.', 'SALE_NOT_FOUND', 404);

    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      if (restoreStock) {
        const stockMatch = this.findStockItem(vendorId, existing.item);
        if (stockMatch) {
          let restoreQty = Number(existing.quantity);
          if (existing.unit && stockMatch.unit && normalizeUnit(existing.unit) !== normalizeUnit(stockMatch.unit)) {
            const converted = convertUnitQuantity(restoreQty, existing.unit, stockMatch.unit);
            if (converted !== null) restoreQty = converted;
          }
          const nextQty = Number(stockMatch.quantity) + restoreQty;
          this.db
            .prepare('UPDATE stock_items SET quantity = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
            .run(nextQty, now, stockMatch.id, vendorId);
          this.db
            .prepare('INSERT INTO stock_movements (vendor_id, stock_item_id, item_name, delta, reason, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(vendorId, stockMatch.id, stockMatch.item_name, restoreQty, `Reversed sale #${saleId}`, source, now);
        }
      }
      this.db.prepare('DELETE FROM sales WHERE id = ? AND vendor_id = ?').run(saleId, vendorId);
      this.logAudit(
        vendorId,
        'sale',
        saleId,
        actionType,
        `${actionType === 'undo' ? 'Undid' : 'Deleted'} sale #${saleId}: ${existing.quantity} ${existing.item} (₹${existing.amount})`,
        existing,
        null,
        source
      );
      this.db.exec('COMMIT');
      return { deleted: true, id: saleId, record: existing };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // --- Expenses CRUD ---
  listExpenses(vendorId, { limit = 50 } = {}) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM expenses WHERE vendor_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(vendorId, limit);
  }

  createExpense(vendorId, payload) {
    this.getVendor(vendorId);
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new LedgerError('Expense amount must be greater than ₹0.', 'INVALID_AMOUNT');
    }
    const item = String(payload.item || 'General expense').trim() || 'General expense';
    const category = String(payload.category || 'supplies').trim() || 'supplies';
    const notes = String(payload.notes || '');
    const source = payload.source || 'web_ui';
    const now = payload.createdAt || new Date().toISOString();

    const res = this.db
      .prepare(`
        INSERT INTO expenses (vendor_id, amount, item, category, notes, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(vendorId, amount, item, category, notes, source, now, now);
    const expense = this.db.prepare('SELECT * FROM expenses WHERE id = ?').get(res.lastInsertRowid);
    this.logAudit(vendorId, 'expense', expense.id, 'create', `Recorded expense: ₹${amount} for ${item}`, null, expense, source);
    return expense;
  }

  updateExpense(vendorId, expenseId, updates, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM expenses WHERE id = ? AND vendor_id = ?').get(expenseId, vendorId);
    if (!existing) throw new LedgerError('Expense not found for this vendor.', 'EXPENSE_NOT_FOUND', 404);

    const amount = updates.amount !== undefined ? Number(updates.amount) : Number(existing.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new LedgerError('Amount must be greater than ₹0.', 'INVALID_AMOUNT');
    const item = updates.item !== undefined ? String(updates.item).trim() || existing.item : existing.item;
    const category = updates.category !== undefined ? String(updates.category).trim() || existing.category : existing.category;
    const notes = updates.notes !== undefined ? String(updates.notes) : existing.notes;
    const now = new Date().toISOString();

    this.db
      .prepare('UPDATE expenses SET amount = ?, item = ?, category = ?, notes = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
      .run(amount, item, category, notes, now, expenseId, vendorId);
    const updated = this.db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
    this.logAudit(vendorId, 'expense', expenseId, 'update', `Updated expense #${expenseId}: ₹${amount} for ${item}`, existing, updated, source);
    return updated;
  }

  deleteExpense(vendorId, expenseId, { source = 'web_ui', actionType = 'delete' } = {}) {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM expenses WHERE id = ? AND vendor_id = ?').get(expenseId, vendorId);
    if (!existing) throw new LedgerError('Expense not found for this vendor.', 'EXPENSE_NOT_FOUND', 404);
    this.db.prepare('DELETE FROM expenses WHERE id = ? AND vendor_id = ?').run(expenseId, vendorId);
    this.logAudit(
      vendorId,
      'expense',
      expenseId,
      actionType,
      `${actionType === 'undo' ? 'Undid' : 'Deleted'} expense #${expenseId}: ₹${existing.amount} for ${existing.item}`,
      existing,
      null,
      source
    );
    return { deleted: true, id: expenseId, record: existing };
  }

  // --- Udhaar / Customer Credit CRUD ---
  listUdhaarAccounts(vendorId) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM udhaar_accounts WHERE vendor_id = ? ORDER BY balance DESC, nickname ASC')
      .all(vendorId);
  }

  listUdhaarTransactions(vendorId, limit = 50) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM udhaar_transactions WHERE vendor_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(vendorId, limit);
  }

  findUdhaarAccount(vendorId, nickname) {
    const q = normalizeItemName(nickname);
    if (!q) return null;
    const rows = this.db.prepare('SELECT * FROM udhaar_accounts WHERE vendor_id = ?').all(vendorId);
    return rows.find((r) => normalizeItemName(r.nickname) === q) || null;
  }

  recordUdhaar(vendorId, { nickname, txType, amount, note = '', source = 'web_ui' }) {
    this.getVendor(vendorId);
    const cleanName = String(nickname || '').trim();
    if (!cleanName) throw new LedgerError('Customer nickname is required.', 'MISSING_CUSTOMER');
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new LedgerError('Udhaar amount must be greater than ₹0.', 'INVALID_AMOUNT');
    }
    if (!['credit', 'repayment'].includes(txType)) {
      throw new LedgerError('Transaction type must be credit or repayment.', 'INVALID_UDHAAR_TYPE');
    }

    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      let account = this.findUdhaarAccount(vendorId, cleanName);
      if (!account) {
        if (txType === 'repayment') {
          throw new LedgerError(`No udhaar account found for "${cleanName}".`, 'UDHAAR_ACCOUNT_NOT_FOUND', 404);
        }
        const res = this.db
          .prepare('INSERT INTO udhaar_accounts (vendor_id, nickname, balance, note, updated_at) VALUES (?, ?, ?, ?, ?)')
          .run(vendorId, cleanName, 0, note, now);
        account = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ?').get(res.lastInsertRowid);
      }

      const beforeBalance = Number(account.balance);
      const nextBalance =
        txType === 'credit' ? beforeBalance + numericAmount : Math.max(0, beforeBalance - numericAmount);

      this.db
        .prepare('UPDATE udhaar_accounts SET balance = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
        .run(nextBalance, now, account.id, vendorId);

      const txRes = this.db
        .prepare(`
          INSERT INTO udhaar_transactions (vendor_id, account_id, nickname, tx_type, amount, note, source, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(vendorId, account.id, account.nickname, txType, numericAmount, note, source, now);

      const updatedAccount = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ?').get(account.id);
      const transaction = this.db.prepare('SELECT * FROM udhaar_transactions WHERE id = ?').get(txRes.lastInsertRowid);

      this.logAudit(
        vendorId,
        'udhaar_transaction',
        transaction.id,
        'create',
        txType === 'credit'
          ? `Added ₹${numericAmount} udhaar for ${account.nickname} (balance ₹${nextBalance})`
          : `Recorded ₹${numericAmount} repayment from ${account.nickname} (balance ₹${nextBalance})`,
        { balance: beforeBalance },
        { balance: nextBalance, transaction },
        source
      );

      this.db.exec('COMMIT');
      return { account: updatedAccount, transaction };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateUdhaarAccount(vendorId, accountId, updates, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ? AND vendor_id = ?').get(accountId, vendorId);
    if (!existing) throw new LedgerError('Customer credit record not found.', 'UDHAAR_ACCOUNT_NOT_FOUND', 404);

    const nickname = updates.nickname !== undefined ? String(updates.nickname).trim() || existing.nickname : existing.nickname;
    const balance = updates.balance !== undefined ? Number(updates.balance) : Number(existing.balance);
    if (!Number.isFinite(balance) || balance < 0) {
      throw new LedgerError('Balance cannot be negative.', 'INVALID_AMOUNT');
    }
    const note = updates.note !== undefined ? String(updates.note) : existing.note;
    const now = new Date().toISOString();

    this.db
      .prepare('UPDATE udhaar_accounts SET nickname = ?, balance = ?, note = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
      .run(nickname, balance, note, now, accountId, vendorId);
    const updated = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ?').get(accountId);
    this.logAudit(
      vendorId,
      'udhaar_account',
      accountId,
      'update',
      `Updated udhaar for ${updated.nickname}: balance ₹${updated.balance}`,
      existing,
      updated,
      source
    );
    return updated;
  }

  deleteUdhaarAccount(vendorId, accountId, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ? AND vendor_id = ?').get(accountId, vendorId);
    if (!existing) throw new LedgerError('Customer credit record not found.', 'UDHAAR_ACCOUNT_NOT_FOUND', 404);
    this.db.prepare('DELETE FROM udhaar_accounts WHERE id = ? AND vendor_id = ?').run(accountId, vendorId);
    this.logAudit(
      vendorId,
      'udhaar_account',
      accountId,
      'delete',
      `Deleted udhaar account for ${existing.nickname} (was ₹${existing.balance})`,
      existing,
      null,
      source
    );
    return { deleted: true, id: accountId };
  }

  deleteUdhaarTransaction(vendorId, txId, { source = 'web_ui', actionType = 'delete' } = {}) {
    this.getVendor(vendorId);
    const tx = this.db.prepare('SELECT * FROM udhaar_transactions WHERE id = ? AND vendor_id = ?').get(txId, vendorId);
    if (!tx) throw new LedgerError('Udhaar transaction not found.', 'UDHAAR_TX_NOT_FOUND', 404);

    const account = this.db.prepare('SELECT * FROM udhaar_accounts WHERE id = ? AND vendor_id = ?').get(tx.account_id, vendorId);
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      if (account) {
        const delta = tx.tx_type === 'credit' ? -Number(tx.amount) : Number(tx.amount);
        const nextBalance = Math.max(0, Number(account.balance) + delta);
        this.db
          .prepare('UPDATE udhaar_accounts SET balance = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
          .run(nextBalance, now, account.id, vendorId);
      }
      this.db.prepare('DELETE FROM udhaar_transactions WHERE id = ? AND vendor_id = ?').run(txId, vendorId);
      this.logAudit(
        vendorId,
        'udhaar_transaction',
        txId,
        actionType,
        `${actionType === 'undo' ? 'Undid' : 'Deleted'} udhaar ${tx.tx_type} of ₹${tx.amount} for ${tx.nickname}`,
        tx,
        null,
        source
      );
      this.db.exec('COMMIT');
      return { deleted: true, id: txId, record: tx };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // --- Reminders CRUD ---
  listReminders(vendorId) {
    this.getVendor(vendorId);
    return this.db
      .prepare('SELECT * FROM reminders WHERE vendor_id = ? ORDER BY completed ASC, due_at ASC')
      .all(vendorId);
  }

  createReminder(vendorId, payload) {
    this.getVendor(vendorId);
    const title = String(payload.title || '').trim();
    if (!title) throw new LedgerError('Reminder title is required.', 'MISSING_REMINDER_TITLE');
    const dueAt = payload.dueAt || new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const timezone = String(payload.timezone || 'Asia/Kolkata').trim();
    const category = String(payload.category || 'restock').trim() || 'restock';
    const source = payload.source || 'web_ui';
    const now = new Date().toISOString();

    const res = this.db
      .prepare(`
        INSERT INTO reminders (vendor_id, title, category, due_at, timezone, completed, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
      `)
      .run(vendorId, title, category, dueAt, timezone, source, now, now);
    const reminder = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(res.lastInsertRowid);
    this.logAudit(vendorId, 'reminder', reminder.id, 'create', `Created reminder: "${title}"`, null, reminder, source);
    return reminder;
  }

  updateReminder(vendorId, reminderId, updates, source = 'web_ui') {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM reminders WHERE id = ? AND vendor_id = ?').get(reminderId, vendorId);
    if (!existing) throw new LedgerError('Reminder not found for this vendor.', 'REMINDER_NOT_FOUND', 404);

    const title = updates.title !== undefined ? String(updates.title).trim() || existing.title : existing.title;
    const category = updates.category !== undefined ? String(updates.category).trim() : existing.category;
    const dueAt = updates.dueAt !== undefined ? updates.dueAt : existing.due_at;
    const timezone = updates.timezone !== undefined ? String(updates.timezone).trim() : (existing.timezone || 'Asia/Kolkata');
    const completed = updates.completed !== undefined ? (updates.completed ? 1 : 0) : existing.completed;
    const now = new Date().toISOString();

    this.db
      .prepare('UPDATE reminders SET title = ?, category = ?, due_at = ?, timezone = ?, completed = ?, updated_at = ? WHERE id = ? AND vendor_id = ?')
      .run(title, category, dueAt, timezone, completed, now, reminderId, vendorId);
    const updated = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(reminderId);
    this.logAudit(vendorId, 'reminder', reminderId, 'update', `Updated reminder "${updated.title}"`, existing, updated, source);
    return updated;
  }

  completeReminder(vendorId, reminderId, source = 'web_ui') {
    return this.updateReminder(vendorId, reminderId, { completed: true }, source);
  }

  deleteReminder(vendorId, reminderId, { source = 'web_ui', actionType = 'delete' } = {}) {
    this.getVendor(vendorId);
    const existing = this.db.prepare('SELECT * FROM reminders WHERE id = ? AND vendor_id = ?').get(reminderId, vendorId);
    if (!existing) throw new LedgerError('Reminder not found for this vendor.', 'REMINDER_NOT_FOUND', 404);
    this.db.prepare('DELETE FROM reminders WHERE id = ? AND vendor_id = ?').run(reminderId, vendorId);
    this.logAudit(
      vendorId,
      'reminder',
      reminderId,
      actionType,
      `${actionType === 'undo' ? 'Undid' : 'Deleted'} reminder "${existing.title}"`,
      existing,
      null,
      source
    );
    return { deleted: true, id: reminderId, record: existing };
  }

  // --- Undo helper for voice or quick dashboard undo ---
  undoEntry(vendorId, ref, source = 'voice_demo') {
    if (!ref || !ref.entityType || !ref.entityId) {
      throw new LedgerError('Nothing recent to undo.', 'NOTHING_TO_UNDO', 404);
    }
    if (ref.entityType === 'sale') {
      return this.deleteSale(vendorId, ref.entityId, { source, restoreStock: true, actionType: 'undo' });
    }
    if (ref.entityType === 'expense') {
      return this.deleteExpense(vendorId, ref.entityId, { source, actionType: 'undo' });
    }
    if (ref.entityType === 'udhaar_transaction') {
      return this.deleteUdhaarTransaction(vendorId, ref.entityId, { source, actionType: 'undo' });
    }
    if (ref.entityType === 'reminder') {
      return this.deleteReminder(vendorId, ref.entityId, { source, actionType: 'undo' });
    }
    if (ref.entityType === 'stock_purchase' && ref.stockItemId && ref.delta) {
      const item = this.db.prepare('SELECT * FROM stock_items WHERE id = ? AND vendor_id = ?').get(ref.stockItemId, vendorId);
      if (!item) throw new LedgerError('Stock item no longer exists.', 'STOCK_NOT_FOUND', 404);
      const nextQty = Number(item.quantity) - Number(ref.delta);
      return this.updateStockItem(
        vendorId,
        item.id,
        { quantity: nextQty, allowNegative: true, reason: 'Undo voice stock purchase' },
        source
      );
    }
    throw new LedgerError('Cannot undo this entry type.', 'UNSUPPORTED_UNDO');
  }

  // --- Calendar Week Helpers (Monday to Sunday, configured local timezone: Asia/Kolkata / +05:30) ---
  getCalendarWeekRange(referenceDate = new Date(), timeZone = 'Asia/Kolkata') {
    // Determine the calendar date in target timezone
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.format(referenceDate).split('-'); // YYYY, MM, DD
    const refYear = Number(parts[0]);
    const refMonth = Number(parts[1]) - 1;
    const refDay = Number(parts[2]);

    // Local noon to avoid boundary drift
    const localDate = new Date(Date.UTC(refYear, refMonth, refDay, 12, 0, 0));
    const dayOfWeek = localDate.getUTCDay(); // 0 is Sunday, 1 is Monday, ..., 6 is Saturday
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

    const mondayUtc = new Date(localDate);
    mondayUtc.setUTCDate(mondayUtc.getUTCDate() + diffToMonday);

    const sundayUtc = new Date(mondayUtc);
    sundayUtc.setUTCDate(sundayUtc.getUTCDate() + 6);

    const pad = (n) => String(n).padStart(2, '0');
    const monStr = `${mondayUtc.getUTCFullYear()}-${pad(mondayUtc.getUTCMonth() + 1)}-${pad(mondayUtc.getUTCDate())}`;
    const sunStr = `${sundayUtc.getUTCFullYear()}-${pad(sundayUtc.getUTCMonth() + 1)}-${pad(sundayUtc.getUTCDate())}`;

    // IST is UTC+05:30
    const startIso = new Date(`${monStr}T00:00:00+05:30`).toISOString();
    const endIso = new Date(`${sunStr}T23:59:59.999+05:30`).toISOString();

    const displayFormatter = new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: 'numeric',
      month: 'short',
    });
    const startDateDisplay = displayFormatter.format(new Date(startIso));
    const endDateDisplay = displayFormatter.format(new Date(endIso));

    return {
      startIso,
      endIso,
      startDateDisplay,
      endDateDisplay,
      timeZone,
    };
  }

  getWeeklyExpenses(vendorId, referenceDate = new Date(), timeZone = 'Asia/Kolkata') {
    this.getVendor(vendorId);
    const range = this.getCalendarWeekRange(referenceDate, timeZone);

    const expenses = this.db
      .prepare(
        'SELECT * FROM expenses WHERE vendor_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC'
      )
      .all(vendorId, range.startIso, range.endIso);

    const total = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const categoryBreakdown = {};
    for (const e of expenses) {
      const cat = e.category || 'other';
      categoryBreakdown[cat] = (categoryBreakdown[cat] || 0) + Number(e.amount);
    }

    return {
      vendorId,
      total,
      count: expenses.length,
      expenses,
      categoryBreakdown,
      startDateDisplay: range.startDateDisplay,
      endDateDisplay: range.endDateDisplay,
      startIso: range.startIso,
      endIso: range.endIso,
      timeZone,
    };
  }

  // --- Summaries & Reports ---
  getPeriodSummary(vendorId, period = 'today', referenceDate = new Date()) {
    this.getVendor(vendorId);
    let startIso;
    let endIso = null;
    let weekRange = null;

    if (period === 'week') {
      weekRange = this.getCalendarWeekRange(referenceDate, 'Asia/Kolkata');
      startIso = weekRange.startIso;
      endIso = weekRange.endIso;
    } else {
      // Today in local timezone
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const parts = formatter.format(referenceDate).split('-');
      startIso = new Date(`${parts[0]}-${parts[1]}-${parts[2]}T00:00:00+05:30`).toISOString();
    }

    const salesQuery = endIso
      ? 'SELECT * FROM sales WHERE vendor_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC'
      : 'SELECT * FROM sales WHERE vendor_id = ? AND created_at >= ? ORDER BY created_at DESC';
    const salesParams = endIso ? [vendorId, startIso, endIso] : [vendorId, startIso];
    const sales = this.db.prepare(salesQuery).all(...salesParams);

    const expQuery = endIso
      ? 'SELECT * FROM expenses WHERE vendor_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC'
      : 'SELECT * FROM expenses WHERE vendor_id = ? AND created_at >= ? ORDER BY created_at DESC';
    const expParams = endIso ? [vendorId, startIso, endIso] : [vendorId, startIso];
    const expenses = this.db.prepare(expQuery).all(...expParams);

    const moveQuery = endIso
      ? 'SELECT * FROM stock_movements WHERE vendor_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at DESC'
      : 'SELECT * FROM stock_movements WHERE vendor_id = ? AND created_at >= ? ORDER BY created_at DESC';
    const moveParams = endIso ? [vendorId, startIso, endIso] : [vendorId, startIso];
    const movements = this.db.prepare(moveQuery).all(...moveParams);
    const stockItems = this.listStock(vendorId);
    const udhaarAccounts = this.listUdhaarAccounts(vendorId);
    const reminders = this.listReminders(vendorId);

    let salesTotal = 0;
    let cashTotal = 0;
    let upiTotal = 0;
    let otherTotal = 0;
    let knownCogsRevenue = 0;
    let knownCogsCost = 0;
    let knownCogsSalesCount = 0;

    for (const s of sales) {
      const amt = Number(s.amount);
      salesTotal += amt;
      if (s.payment_type === 'cash') cashTotal += amt;
      else if (s.payment_type === 'upi') upiTotal += amt;
      else otherTotal += amt;

      if (s.unit_cost !== null && s.unit_cost !== undefined && Number.isFinite(Number(s.unit_cost))) {
        knownCogsSalesCount += 1;
        knownCogsRevenue += amt;
        knownCogsCost += Number(s.unit_cost) * Number(s.quantity || 1);
      }
    }

    const expensesTotal = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
    // Group stock movements by canonical item and unit rather than combining unlike units
    const stockMovementsByUnit = {};
    for (const m of movements) {
      const stockItem = stockItems.find((i) => i.id === m.stock_item_id);
      const unit = stockItem?.unit || 'pcs';
      const itemName = stockItem?.item_name || 'Item';
      const key = `${itemName} (${unit})`;
      if (!stockMovementsByUnit[key]) {
        stockMovementsByUnit[key] = { itemName, unit, added: 0, sold: 0 };
      }
      const delta = Number(m.delta);
      if (delta > 0) stockMovementsByUnit[key].added += delta;
      else if (delta < 0) stockMovementsByUnit[key].sold += Math.abs(delta);
    }

    const stockAddedUnits = movements.filter((m) => Number(m.delta) > 0).reduce((s, m) => s + Number(m.delta), 0);
    const stockSoldUnits = movements.filter((m) => Number(m.delta) < 0).reduce((s, m) => s + Math.abs(Number(m.delta)), 0);
    const lowStockItems = stockItems.filter((i) => i.isLowStock);

    const activeDebtors = udhaarAccounts.filter((a) => Number(a.balance) > 0);
    const outstandingUdhaarTotal = activeDebtors.reduce((s, a) => s + Number(a.balance), 0);

    const nowIso = referenceDate.toISOString();
    const pendingReminders = reminders.filter((r) => !r.completed);
    const dueReminders = pendingReminders.filter((r) => r.due_at <= nowIso);

    // Crucial business rule: Never call (sales - expenses) "profit".
    // Only show estimated gross profit when cost of goods sold is known.
    const estimatedProfit =
      knownCogsSalesCount > 0
        ? {
            isEstimate: true,
            amount: Math.round((knownCogsRevenue - knownCogsCost) * 100) / 100,
            coveredSalesCount: knownCogsSalesCount,
            totalSalesCount: sales.length,
            note: `Estimate based only on ${knownCogsSalesCount} of ${sales.length} sale(s) where unit cost is known.`,
          }
        : null;

    return {
      period,
      startIso,
      endIso,
      weekRange,
      salesCount: sales.length,
      salesTotal,
      expensesCount: expenses.length,
      expensesTotal,
      paymentTotalsNote: 'Vendor-recorded totals only — not payment-verified',
      cashTotal,
      upiTotal,
      otherTotal,
      stock: {
        addedUnits: stockAddedUnits,
        soldUnits: stockSoldUnits,
        movementsByUnit: stockMovementsByUnit,
        lowStockCount: lowStockItems.length,
        lowStockItems,
      },
      udhaar: {
        outstandingTotal: outstandingUdhaarTotal,
        debtorCount: activeDebtors.length,
        debtors: activeDebtors,
      },
      reminders: {
        pendingCount: pendingReminders.length,
        dueCount: dueReminders.length,
        dueReminders,
        upcomingReminders: pendingReminders.slice(0, 5),
      },
      estimatedProfit,
    };
  }
}

module.exports = {
  LedgerService,
  LedgerError,
  normalizeItemName,
  singularize,
};

const http = require('http');
const { createAppServer } = require('./src/server');

async function testAllEndpoints() {
  const app = createAppServer({
    rootDir: __dirname,
    databasePath: './data/boli-ledger.sqlite',
  });
  const server = app.server;

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log('Test server listening on port:', port);

  function request(method, path, body = null) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          headers: {
            'Content-Type': 'application/json',
          },
        },
        (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) });
            } catch {
              resolve({ status: res.statusCode, headers: res.headers, raw: data });
            }
          });
        }
      );
      req.on('error', reject);
      if (body) req.write(JSON.stringify(body));
      req.end();
    });
  }

  const results = [];

  // 1. GET /api/status
  const rStatus = await request('GET', '/api/status');
  results.push({ name: 'GET /api/status', ok: rStatus.status === 200 && rStatus.body.database?.configured });

  // 2. GET /api/vendors
  const rVendors = await request('GET', '/api/vendors');
  results.push({ name: 'GET /api/vendors', ok: rVendors.status === 200 && rVendors.body.vendors?.length >= 2 });
  const vendorId = rVendors.body.vendors[0].id;

  // 3. GET /api/dashboard
  const rDash = await request('GET', `/api/dashboard?vendorId=${vendorId}`);
  results.push({ name: 'GET /api/dashboard', ok: rDash.status === 200 && rDash.body.today !== undefined && rDash.body.week !== undefined });

  // 4. Sales CRUD
  const rSaleCreate = await request('POST', `/api/sales?vendorId=${vendorId}`, {
    item: 'Test Tea',
    quantity: 2,
    amount: 30,
    paymentType: 'cash',
  });
  results.push({ name: 'POST /api/sales', ok: rSaleCreate.status === 201 && rSaleCreate.body.sale?.id });
  const saleId = rSaleCreate.body.sale.id;

  const rSaleUpdate = await request('PUT', `/api/sales/${saleId}?vendorId=${vendorId}`, {
    amount: 35,
    correctionReason: 'Wrong initial amount',
  });
  results.push({ name: 'PUT /api/sales/:id', ok: rSaleUpdate.status === 200 && rSaleUpdate.body.sale?.amount === 35 });

  const rSaleDelete = await request('DELETE', `/api/sales/${saleId}?vendorId=${vendorId}`, {
    reason: 'Mistake sale',
  });
  results.push({ name: 'DELETE /api/sales/:id', ok: rSaleDelete.status === 200 && rSaleDelete.body.deleted });

  // 5. Expenses CRUD
  const rExpCreate = await request('POST', `/api/expenses?vendorId=${vendorId}`, {
    item: 'Paper cups',
    amount: 40,
    category: 'supplies',
  });
  results.push({ name: 'POST /api/expenses', ok: rExpCreate.status === 201 && rExpCreate.body.expense?.id });
  const expId = rExpCreate.body.expense.id;

  const rExpUpdate = await request('PUT', `/api/expenses/${expId}?vendorId=${vendorId}`, {
    amount: 45,
    correctionReason: 'Added extra cups',
  });
  results.push({ name: 'PUT /api/expenses/:id', ok: rExpUpdate.status === 200 && rExpUpdate.body.expense?.amount === 45 });

  const rExpDelete = await request('DELETE', `/api/expenses/${expId}?vendorId=${vendorId}`, {
    reason: 'Duplicate bill',
  });
  results.push({ name: 'DELETE /api/expenses/:id', ok: rExpDelete.status === 200 && rExpDelete.body.deleted });

  // 6. Stock Purchase & Threshold
  const rStockAdd = await request('POST', `/api/stock?vendorId=${vendorId}`, {
    itemName: 'Water bottle 1L',
    quantity: 24,
    unit: 'bottles',
    lowStockThreshold: 6,
  });
  results.push({ name: 'POST /api/stock', ok: rStockAdd.status === 201 && rStockAdd.body.item?.quantity >= 24 });
  const stockId = rStockAdd.body.item.id;

  const rStockUpdate = await request('PUT', `/api/stock/${stockId}?vendorId=${vendorId}`, {
    lowStockThreshold: 8,
  });
  results.push({ name: 'PUT /api/stock/:id', ok: rStockUpdate.status === 200 && rStockUpdate.body.item?.low_stock_threshold === 8 });

  // 7. Udhaar Credit & Repayment
  const rUdhaarCredit = await request('POST', `/api/udhaar?vendorId=${vendorId}`, {
    nickname: 'Sunil',
    txType: 'credit',
    amount: 150,
    note: 'Tea and biscuits',
  });
  results.push({ name: 'POST /api/udhaar (credit)', ok: rUdhaarCredit.status === 201 && rUdhaarCredit.body.account?.balance >= 150 });
  const accountId = rUdhaarCredit.body.account.id;

  const rUdhaarRepay = await request('POST', `/api/udhaar?vendorId=${vendorId}`, {
    nickname: 'Sunil',
    txType: 'repayment',
    amount: 50,
  });
  results.push({ name: 'POST /api/udhaar (repay)', ok: rUdhaarRepay.status === 201 && rUdhaarRepay.body.account !== undefined });

  // 8. Reminders Lifecycle
  const due = new Date(Date.now() + 3600000).toISOString();
  const rRemCreate = await request('POST', `/api/reminders?vendorId=${vendorId}`, {
    title: 'Order fresh milk',
    dueAt: due,
    category: 'restock',
  });
  results.push({ name: 'POST /api/reminders', ok: rRemCreate.status === 201 && rRemCreate.body.reminder?.id });
  const remId = rRemCreate.body.reminder.id;

  const rRemUpdate = await request('PUT', `/api/reminders/${remId}?vendorId=${vendorId}`, {
    title: 'Order buffalo milk',
  });
  results.push({ name: 'PUT /api/reminders/:id', ok: rRemUpdate.status === 200 && rRemUpdate.body.reminder?.title === 'Order buffalo milk' });

  const rRemComplete = await request('POST', `/api/reminders/${remId}/complete?vendorId=${vendorId}`);
  results.push({ name: 'POST /api/reminders/:id/complete', ok: rRemComplete.status === 200 && rRemComplete.body.reminder?.completed === 1 });

  const rRemDelete = await request('DELETE', `/api/reminders/${remId}?vendorId=${vendorId}`);
  results.push({ name: 'DELETE /api/reminders/:id', ok: rRemDelete.status === 200 && rRemDelete.body.deleted });

  // 9. Reports
  const rRepToday = await request('GET', `/api/reports?vendorId=${vendorId}&period=today`);
  results.push({ name: 'GET /api/reports?period=today', ok: rRepToday.status === 200 && rRepToday.body.report?.salesTotal !== undefined });

  const rRepWeek = await request('GET', `/api/reports?vendorId=${vendorId}&period=week`);
  results.push({ name: 'GET /api/reports?period=week', ok: rRepWeek.status === 200 && rRepWeek.body.report?.stock?.movementsByUnit !== undefined });

  // 10. Audit Log
  const rAudit = await request('GET', `/api/audit?vendorId=${vendorId}`);
  results.push({ name: 'GET /api/audit', ok: rAudit.status === 200 && Array.isArray(rAudit.body.audit) && rAudit.body.audit.length > 0 });

  // 11. Vendor Voice Settings
  const rVendorUpdate = await request('PUT', `/api/vendors/${vendorId}`, {
    preferredLanguage: 'te-IN',
    slowerVoice: true,
  });
  results.push({ name: 'PUT /api/vendors/:id', ok: rVendorUpdate.status === 200 && rVendorUpdate.body.vendor?.preferred_language === 'te-IN' });

  // 12. Call Lifecycle (Start, Language Select, Action Turn, Confirm, End)
  const rCallStart = await request('POST', '/api/call/start', {
    vendorId,
    initialLanguage: 'te-IN',
  });
  results.push({ name: 'POST /api/call/start', ok: rCallStart.status === 201 && rCallStart.body.callId });
  const callId = rCallStart.body.callId;

  // Turn 1: Select Telugu using canonical dtmf key '4'
  const rLangTurn = await request('POST', '/api/call/turn', {
    callId,
    dtmf: '4',
  });
  results.push({ name: 'POST /api/call/turn (language select)', ok: rLangTurn.status === 200 && rLangTurn.body.state === 'LISTEN_ACTION' });

  // Turn 2: Record Sale in Telugu
  const rCallTurn = await request('POST', '/api/call/turn', {
    callId,
    text: 'అమ్మకం ₹50 నగదు',
  });
  results.push({ name: 'POST /api/call/turn (action turn)', ok: rCallTurn.status === 200 && rCallTurn.body.state === 'CONFIRM_SAVE' });

  // Turn 3: Confirm Save
  const rCallConfirm = await request('POST', '/api/call/turn', {
    callId,
    dtmf: '1',
  });
  results.push({ name: 'POST /api/call/turn (confirm save)', ok: rCallConfirm.status === 200 && rCallConfirm.body.saved });

  const rCallEnd = await request('POST', '/api/call/end', { callId });
  results.push({ name: 'POST /api/call/end', ok: rCallEnd.status === 200 && rCallEnd.body.state === 'ENDED' });

  // 13. Static Assets Serving
  const rHtml = await request('GET', '/');
  results.push({ name: 'GET / (index.html)', ok: rHtml.status === 200 && rHtml.raw.includes('Boli Ledger') });

  const rCss = await request('GET', '/styles.css');
  results.push({ name: 'GET /styles.css', ok: rCss.status === 200 && rCss.raw.includes('--primary') });

  const rCallDemo = await request('GET', '/callDemo.js');
  results.push({ name: 'GET /callDemo.js', ok: rCallDemo.status === 200 && rCallDemo.raw.includes('BrowserCallController') });

  const rApp = await request('GET', '/app.js');
  results.push({ name: 'GET /app.js', ok: rApp.status === 200 && rApp.raw.includes('callCtrl') });

  server.close();

  console.log('\n--- API & Workflow Verification Summary ---');
  let passCount = 0;
  for (const r of results) {
    if (r.ok) {
      passCount++;
      console.log(`[PASS] ${r.name}`);
    } else {
      console.error(`[FAIL] ${r.name}`);
    }
  }
  console.log(`\nTotal verified: ${passCount} / ${results.length} endpoints & user workflows passed.`);
}

testAllEndpoints().catch(console.error);

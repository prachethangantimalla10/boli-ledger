const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { URL } = require('node:url');
const { spawn } = require('node:child_process');

const { getServerEnv, getPublicConnectionStatus } = require('./config/env');
const { createDatabase, seedDemoData, resetDemoData } = require('./db/database');
const { LedgerService, LedgerError } = require('./db/ledgerService');
const { ConversationEngine } = require('./voice/conversationEngine');
const { resolveAvailableLanguages } = require('./voice/languages');
const { SarvamProvider } = require('./providers/sarvam');
const { buildGatherXml, buildHangupXml, verifyExotelRequest } = require('./providers/exotel');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new LedgerError('Payload too large.', 'PAYLOAD_TOO_LARGE', 413));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(raw);
        return resolve(Object.fromEntries(params.entries()));
      }
      try {
        return resolve(JSON.parse(raw));
      } catch {
        return reject(new LedgerError('Invalid JSON request body.', 'INVALID_JSON', 400));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendXml(res, status, xml) {
  res.writeHead(status, {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(xml);
}

function createAppServer(options = {}) {
  const rootDir = options.rootDir || path.resolve(__dirname, '..');
  const baseEnv = getServerEnv(rootDir);
  const env = {
    ...baseEnv,
    ...(options.envOverrides || {}),
    exotel: { ...baseEnv.exotel, ...(options.envOverrides?.exotel || {}) },
    sarvam: { ...baseEnv.sarvam, ...(options.envOverrides?.sarvam || {}) },
  };

  const dbPath = options.databasePath || env.databasePath;
  const db = createDatabase(dbPath);
  seedDemoData(db);

  const ledger = new LedgerService(db);
  const sarvam = new SarvamProvider(env.sarvam);
  const statusInfo = getPublicConnectionStatus(env);
  const engine = new ConversationEngine(ledger, { sarvamConfigured: sarvam.isConfigured() });
  const publicDir = path.join(__dirname, 'public');
  const testResultsPath = options.testResultsPath || path.join(rootDir, 'tests', 'last-results.json');

  function getVendorId(urlObj, body = {}) {
    return urlObj.searchParams.get('vendorId') || body.vendorId || 'asha-tea';
  }

  const requestListener = async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    try {
      // --- Health & Status ---
      if (method === 'GET' && pathname === '/api/status') {
        return sendJson(res, 200, {
          ...statusInfo,
          languages: resolveAvailableLanguages({ sarvamConfigured: sarvam.isConfigured() }),
        });
      }

      if (method === 'GET' && pathname === '/api/languages') {
        const reported = urlObj.searchParams.get('supported');
        const reportedCodes = reported ? reported.split(',').filter(Boolean) : null;
        return sendJson(res, 200, {
          sarvamConfigured: sarvam.isConfigured(),
          languages: resolveAvailableLanguages({
            sarvamConfigured: sarvam.isConfigured(),
            reportedSupportedCodes: reportedCodes,
          }),
        });
      }

      // --- Vendors ---
      if (method === 'GET' && pathname === '/api/vendors') {
        return sendJson(res, 200, { vendors: ledger.listVendors() });
      }

      const vendorSettingsMatch = pathname.match(/^\/api\/vendors\/([^/]+)(?:\/settings)?$/);
      if ((method === 'PATCH' || method === 'PUT') && vendorSettingsMatch) {
        const body = await readBody(req);
        const vendor = ledger.updateVendorSettings(decodeURIComponent(vendorSettingsMatch[1]), body);
        return sendJson(res, 200, { vendor });
      }

      // --- Dashboard snapshot (single call for fast mobile loading) ---
      if (method === 'GET' && pathname === '/api/dashboard') {
        const vendorId = getVendorId(urlObj);
        const vendor = ledger.getVendor(vendorId);
        return sendJson(res, 200, {
          vendor,
          today: ledger.getPeriodSummary(vendorId, 'today'),
          week: ledger.getPeriodSummary(vendorId, 'week'),
          sales: ledger.listSales(vendorId, { limit: 40 }),
          expenses: ledger.listExpenses(vendorId, { limit: 40 }),
          stock: ledger.listStock(vendorId),
          stockMovements: ledger.listStockMovements(vendorId, 25),
          udhaarAccounts: ledger.listUdhaarAccounts(vendorId),
          udhaarTransactions: ledger.listUdhaarTransactions(vendorId, 30),
          reminders: ledger.listReminders(vendorId),
          auditLogs: ledger.listAuditLogs(vendorId, 40),
        });
      }

      // --- Sales CRUD ---
      if (method === 'GET' && pathname === '/api/sales') {
        return sendJson(res, 200, { sales: ledger.listSales(getVendorId(urlObj)) });
      }
      if (method === 'POST' && pathname === '/api/sales') {
        const body = await readBody(req);
        const result = ledger.createSale(getVendorId(urlObj, body), body);
        return sendJson(res, 201, result);
      }
      const saleIdMatch = pathname.match(/^\/api\/sales\/(\d+)$/);
      if (saleIdMatch && (method === 'PATCH' || method === 'PUT')) {
        const body = await readBody(req);
        const sale = ledger.updateSale(getVendorId(urlObj, body), Number(saleIdMatch[1]), body);
        return sendJson(res, 200, { sale });
      }
      if (saleIdMatch && method === 'DELETE') {
        const result = ledger.deleteSale(getVendorId(urlObj), Number(saleIdMatch[1]));
        return sendJson(res, 200, result);
      }

      // --- Expenses CRUD ---
      if (method === 'GET' && pathname === '/api/expenses') {
        return sendJson(res, 200, { expenses: ledger.listExpenses(getVendorId(urlObj)) });
      }
      if (method === 'POST' && pathname === '/api/expenses') {
        const body = await readBody(req);
        const expense = ledger.createExpense(getVendorId(urlObj, body), body);
        return sendJson(res, 201, { expense });
      }
      const expenseIdMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
      if (expenseIdMatch && (method === 'PATCH' || method === 'PUT')) {
        const body = await readBody(req);
        const expense = ledger.updateExpense(getVendorId(urlObj, body), Number(expenseIdMatch[1]), body);
        return sendJson(res, 200, { expense });
      }
      if (expenseIdMatch && method === 'DELETE') {
        const result = ledger.deleteExpense(getVendorId(urlObj), Number(expenseIdMatch[1]));
        return sendJson(res, 200, result);
      }

      // --- Stock CRUD ---
      if (method === 'GET' && pathname === '/api/stock') {
        const vendorId = getVendorId(urlObj);
        return sendJson(res, 200, {
          stock: ledger.listStock(vendorId),
          movements: ledger.listStockMovements(vendorId),
        });
      }
      if (method === 'POST' && pathname === '/api/stock') {
        const body = await readBody(req);
        const item = ledger.addOrUpdateStockPurchase(getVendorId(urlObj, body), body);
        return sendJson(res, 201, { item });
      }
      const stockIdMatch = pathname.match(/^\/api\/stock\/(\d+)$/);
      if (stockIdMatch && (method === 'PATCH' || method === 'PUT')) {
        const body = await readBody(req);
        const item = ledger.updateStockItem(getVendorId(urlObj, body), Number(stockIdMatch[1]), body);
        return sendJson(res, 200, { item });
      }
      if (stockIdMatch && method === 'DELETE') {
        const result = ledger.deleteStockItem(getVendorId(urlObj), Number(stockIdMatch[1]));
        return sendJson(res, 200, result);
      }

      // --- Udhaar CRUD ---
      if (method === 'GET' && pathname === '/api/udhaar') {
        const vendorId = getVendorId(urlObj);
        return sendJson(res, 200, {
          accounts: ledger.listUdhaarAccounts(vendorId),
          transactions: ledger.listUdhaarTransactions(vendorId),
        });
      }
      if (method === 'POST' && pathname === '/api/udhaar') {
        const body = await readBody(req);
        const result = ledger.recordUdhaar(getVendorId(urlObj, body), body);
        return sendJson(res, 201, result);
      }
      const udhaarAccMatch = pathname.match(/^\/api\/udhaar\/accounts\/(\d+)$/);
      if (udhaarAccMatch && (method === 'PATCH' || method === 'PUT')) {
        const body = await readBody(req);
        const account = ledger.updateUdhaarAccount(getVendorId(urlObj, body), Number(udhaarAccMatch[1]), body);
        return sendJson(res, 200, { account });
      }
      if (udhaarAccMatch && method === 'DELETE') {
        const result = ledger.deleteUdhaarAccount(getVendorId(urlObj), Number(udhaarAccMatch[1]));
        return sendJson(res, 200, result);
      }
      const udhaarTxMatch = pathname.match(/^\/api\/udhaar\/transactions\/(\d+)$/);
      if (udhaarTxMatch && method === 'DELETE') {
        const result = ledger.deleteUdhaarTransaction(getVendorId(urlObj), Number(udhaarTxMatch[1]));
        return sendJson(res, 200, result);
      }

      // --- Reminders CRUD ---
      if (method === 'GET' && pathname === '/api/reminders') {
        return sendJson(res, 200, { reminders: ledger.listReminders(getVendorId(urlObj)) });
      }
      if (method === 'POST' && pathname === '/api/reminders') {
        const body = await readBody(req);
        const reminder = ledger.createReminder(getVendorId(urlObj, body), body);
        return sendJson(res, 201, { reminder });
      }
      const remIdMatch = pathname.match(/^\/api\/reminders\/(\d+)$/);
      const remCompleteMatch = pathname.match(/^\/api\/reminders\/(\d+)\/complete$/);
      if (remCompleteMatch && method === 'POST') {
        const body = await readBody(req);
        const reminder = ledger.completeReminder(getVendorId(urlObj, body), Number(remCompleteMatch[1]));
        return sendJson(res, 200, { reminder });
      }
      if (remIdMatch && (method === 'PATCH' || method === 'PUT')) {
        const body = await readBody(req);
        const reminder = ledger.updateReminder(getVendorId(urlObj, body), Number(remIdMatch[1]), body);
        return sendJson(res, 200, { reminder });
      }
      if (remIdMatch && method === 'DELETE') {
        const result = ledger.deleteReminder(getVendorId(urlObj), Number(remIdMatch[1]));
        return sendJson(res, 200, result);
      }

      // --- Weekly Expenses dedicated endpoint ---
      if (method === 'GET' && pathname === '/api/expenses/weekly') {
        const vendorId = getVendorId(urlObj);
        const refDate = urlObj.searchParams.get('date') ? new Date(urlObj.searchParams.get('date')) : new Date();
        const weekly = ledger.getWeeklyExpenses(vendorId, refDate);
        return sendJson(res, 200, { weekly });
      }

      // --- Reports & Audit & Demo Reset ---
      if (method === 'GET' && pathname === '/api/reports') {
        const vendorId = getVendorId(urlObj);
        const period = urlObj.searchParams.get('period') === 'week' ? 'week' : 'today';
        return sendJson(res, 200, { report: ledger.getPeriodSummary(vendorId, period) });
      }
      if (method === 'GET' && pathname === '/api/audit') {
        const vendorId = getVendorId(urlObj);
        const logs = ledger.listAuditLogs(vendorId);
        return sendJson(res, 200, { logs, audit: logs });
      }
      if (method === 'POST' && pathname === '/api/demo/reset') {
        resetDemoData(db);
        return sendJson(res, 200, { ok: true, message: 'Demo ledger restored to sample data.' });
      }

      // --- Browser Demo Call Engine API ---
      if (method === 'POST' && pathname === '/api/call/start') {
        const body = await readBody(req);
        const session = engine.startSession({
          vendorId: getVendorId(urlObj, body),
          reportedSupportedCodes: body.supportedLanguages || null,
          source: 'voice_demo',
          initialLanguage: body.initialLanguage || null,
        });
        return sendJson(res, 201, session);
      }
      if (method === 'POST' && pathname === '/api/call/turn') {
        const body = await readBody(req);
        if (!body.callId) throw new LedgerError('callId is required.', 'MISSING_CALL_ID');
        const result = engine.handleTurn(body.callId, {
          text: body.text || '',
          dtmf: body.dtmf || '',
          confidence: body.confidence !== undefined ? Number(body.confidence) : 1,
        });
        return sendJson(res, 200, result);
      }
      if (method === 'POST' && pathname === '/api/call/end') {
        const body = await readBody(req);
        if (!body.callId) throw new LedgerError('callId is required.', 'MISSING_CALL_ID');
        const result = engine.endSession(body.callId);
        if (!result) throw new LedgerError('Call session not found.', 'CALL_NOT_FOUND', 404);
        return sendJson(res, 200, result);
      }

      // --- Optional Server-Side Sarvam TTS ---
      if (method === 'POST' && pathname === '/api/speech/tts') {
        const body = await readBody(req);
        const ttsResult = await sarvam.synthesizeSpeech({
          text: body.text || '',
          language: body.language || 'hi-IN',
          pace: body.slower ? 0.8 : 1.0,
        });
        if (!ttsResult.ok) {
          return sendJson(res, 503, ttsResult);
        }
        return sendJson(res, 200, ttsResult);
      }

      // --- Real Phone Mode: Exotel Inbound & Step Webhooks ---
      if (method === 'POST' && pathname === '/api/telephony/exotel/inbound') {
        if (!verifyExotelRequest(req.headers, env)) {
          return sendJson(res, 403, { error: 'Invalid telephony webhook secret.' });
        }
        if (!statusInfo.realPhoneReady) {
          return sendJson(res, 503, {
            error: 'Exotel telephony is not configured on this server.',
            missingEnvVars: statusInfo.telephony.missingEnvVars,
          });
        }
        const body = await readBody(req);
        const callId = body.CallSid || `exotel_${Date.now()}`;
        const vendorId = urlObj.searchParams.get('vendorId') || 'asha-tea';
        const session = engine.startSession({
          vendorId,
          callId,
          source: 'telephony',
        });
        const xml = buildGatherXml({
          promptText: session.reply,
          actionUrl: `/api/telephony/exotel/step?callId=${encodeURIComponent(callId)}`,
          language: session.language,
        });
        return sendXml(res, 200, xml);
      }

      if (method === 'POST' && pathname === '/api/telephony/exotel/step') {
        if (!verifyExotelRequest(req.headers, env)) {
          return sendJson(res, 403, { error: 'Invalid telephony webhook secret.' });
        }
        const body = await readBody(req);
        const callId = urlObj.searchParams.get('callId') || body.CallSid;
        if (!callId || !engine.getSession(callId)) {
          return sendXml(res, 200, buildHangupXml({ promptText: 'Your call session has ended. Thank you.' }));
        }
        const result = engine.handleTurn(callId, {
          dtmf: body.Digits || '',
          text: body.SpeechResult || body.Transcript || '',
          confidence: body.Confidence !== undefined ? Number(body.Confidence) : 1,
        });
        if (result.state === 'ENDED') {
          return sendXml(res, 200, buildHangupXml({ promptText: result.reply, language: result.language }));
        }
        const xml = buildGatherXml({
          promptText: result.reply,
          actionUrl: `/api/telephony/exotel/step?callId=${encodeURIComponent(callId)}`,
          language: result.language,
        });
        return sendXml(res, 200, xml);
      }

      // --- Automated Test Checklist Results ---
      if (method === 'GET' && pathname === '/api/tests/results') {
        if (fs.existsSync(testResultsPath)) {
          const parsed = JSON.parse(fs.readFileSync(testResultsPath, 'utf8'));
          return sendJson(res, 200, parsed);
        }
        return sendJson(res, 200, {
          ranAt: null,
          summary: { total: 0, passed: 0, failed: 0 },
          tests: [],
          note: 'Tests have not been run yet. Run `npm test` or click Run Automated Tests.',
        });
      }

      if (method === 'POST' && pathname === '/api/tests/run') {
        const runnerPath = path.join(rootDir, 'tests', 'run-tests.js');
        if (!fs.existsSync(runnerPath)) {
          return sendJson(res, 404, { error: 'Test runner not found.' });
        }
        await new Promise((resolve, reject) => {
          const child = spawn(process.execPath, [runnerPath], { cwd: rootDir });
          child.on('exit', () => resolve());
          child.on('error', reject);
        });
        const parsed = fs.existsSync(testResultsPath)
          ? JSON.parse(fs.readFileSync(testResultsPath, 'utf8'))
          : { ranAt: new Date().toISOString(), summary: { total: 0, passed: 0, failed: 0 }, tests: [] };
        return sendJson(res, 200, parsed);
      }

      // --- Static Frontend Assets ---
      if (method === 'GET' || method === 'HEAD') {
        const relPath = pathname === '/' ? '/index.html' : pathname;
        const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
        const fullPath = path.join(publicDir, safePath);
        if (fullPath.startsWith(publicDir) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          const ext = path.extname(fullPath).toLowerCase();
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
          if (method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(fullPath).pipe(res);
          return;
        }
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (err instanceof LedgerError) {
        return sendJson(res, err.status, {
          error: err.message,
          code: err.code,
          details: err.details,
        });
      }
      return sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  };

  const server = http.createServer(requestListener);

  return { server, requestListener, db, ledger, engine, env, statusInfo };
}

if (require.main === module) {
  const { server, env, statusInfo } = createAppServer();
  server.listen(env.port, env.host, () => {
    console.log(`Boli Ledger running at http://${env.host}:${env.port}`);
    console.log(`Mode: ${statusInfo.realPhoneReady ? `Real Phone (${statusInfo.assignedPhoneNumber})` : 'Browser Demo Mode (no phone number configured)'}`);
  });
}

module.exports = {
  createAppServer,
};

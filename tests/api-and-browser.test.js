const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');
const { createAppServer } = require('../src/server');

function createTestClient(requestListener) {
  return async function invoke(urlPath, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(options.headers || {})) {
      headers[k.toLowerCase()] = v;
    }
    headers.host = '127.0.0.1';

    const bodyText =
      options.body === undefined || options.body === null
        ? ''
        : typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);

    const req = Readable.from(bodyText ? [Buffer.from(bodyText, 'utf8')] : []);
    req.url = urlPath;
    req.method = method;
    req.headers = headers;

    return new Promise((resolve, reject) => {
      const chunks = [];
      let statusCode = 200;
      let resHeaders = {};

      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          resHeaders = { ...resHeaders, ...hdrs };
          return this;
        },
        setHeader(k, v) {
          resHeaders[k.toLowerCase()] = v;
        },
        write(chunk) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          return true;
        },
        end(chunk) {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: statusCode,
            ok: statusCode >= 200 && statusCode < 300,
            headers: resHeaders,
            async text() {
              return raw;
            },
            async json() {
              return JSON.parse(raw || '{}');
            },
          });
        },
        on() {
          return this;
        },
        once() {
          return this;
        },
        emit() {
          return false;
        },
      };

      Promise.resolve(requestListener(req, res)).catch(reject);
    });
  };
}

function setupApp(envOverrides = {}) {
  const { requestListener, db, ledger, statusInfo } = createAppServer({
    databasePath: ':memory:',
    envOverrides,
  });
  return { invoke: createTestClient(requestListener), db, ledger, statusInfo };
}

describe('HTTP API, No-Credentials Demo Path, Provider Readiness & Browser Mic Denial', () => {
  it('runs honestly in demo mode with no phone number or secrets leaked when credentials are absent', async () => {
    const { invoke } = setupApp({
      exotel: { accountSid: '', apiKey: '', apiToken: '', phoneNumber: '' },
      sarvam: { apiKey: '' },
    });

    const statusRes = await invoke('/api/status');
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.equal(status.realPhoneReady, false);
    assert.equal(status.assignedPhoneNumber, null);
    assert.ok(status.telephony.missingEnvVars.includes('EXOTEL_PHONE_NUMBER'));
    assert.ok(status.speech.missingEnvVars.includes('SARVAM_API_KEY'));

    // Client JS files must never contain secret env keys or provider credentials
    const appJs = fs.readFileSync(path.join(__dirname, '../src/public/app.js'), 'utf8');
    const callJs = fs.readFileSync(path.join(__dirname, '../src/public/callDemo.js'), 'utf8');
    assert.ok(!appJs.includes('EXOTEL_API_TOKEN'));
    assert.ok(!callJs.includes('SARVAM_API_KEY'));

    // Inbound Exotel webhook returns honest 503 when unconfigured
    const exotelRes = await invoke('/api/telephony/exotel/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ CallSid: 'test_call_1' }),
    });
    assert.equal(exotelRes.status, 503);

    // Failed API call returns honest error JSON
    const badSale = await invoke('/api/sales?vendorId=asha-tea', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: 'Tea', amount: -5, paymentType: 'cash' }),
    });
    assert.equal(badSale.status, 400);
    const badJson = await badSale.json();
    assert.ok(badJson.error);
  });

  it('routes inbound Exotel webhooks into the shared conversation engine when configured', async () => {
    const { invoke, ledger } = setupApp({
      exotel: {
        accountSid: 'sid_test',
        apiKey: 'key_test',
        apiToken: 'tok_test',
        phoneNumber: '+918040001234',
      },
    });

    const status = await (await invoke('/api/status')).json();
    assert.equal(status.realPhoneReady, true);
    assert.equal(status.assignedPhoneNumber, '+918040001234');

    const beforeSales = ledger.getPeriodSummary('asha-tea', 'today').salesTotal;

    const inbound = await invoke('/api/telephony/exotel/inbound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'CallSid=exo_123',
    });
    assert.equal(inbound.status, 200);
    const xml1 = await inbound.text();
    assert.match(xml1, /Welcome to Boli Ledger/i);

    await invoke('/api/telephony/exotel/step?callId=exo_123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'Digits=1',
    });

    const step2 = await invoke('/api/telephony/exotel/step?callId=exo_123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'SpeechResult=' + encodeURIComponent('Sale, ₹50, cash'),
    });
    const xml2 = await step2.text();
    assert.match(xml2, /Press 1 or say/i);

    await invoke('/api/telephony/exotel/step?callId=exo_123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'Digits=1',
    });

    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').salesTotal, beforeSales + 50);
  });

  it('handles browser microphone permission denial gracefully and completes call via keypad & text', async () => {
    const { invoke, ledger } = setupApp();
    const callDemoSource = fs.readFileSync(path.join(__dirname, '../src/public/callDemo.js'), 'utf8');
    const micUpdates = [];
    let latestSession = null;

    const sandbox = {
      window: {
        navigator: {},
        speechSynthesis: null,
      },
      navigator: {
        mediaDevices: {
          async getUserMedia() {
            const err = new Error('Permission denied');
            err.name = 'NotAllowedError';
            throw err;
          },
        },
      },
      fetch: (url, opts) => invoke(url, opts),
      console,
    };
    sandbox.window.navigator = sandbox.navigator;
    vm.runInNewContext(callDemoSource, sandbox);

    const BrowserCallController = sandbox.window.BrowserCallController;
    const ctrl = new BrowserCallController({
      sarvamConfigured: false,
      onMicStatus: (kind, msg) => micUpdates.push({ kind, msg }),
      onSessionUpdate: (s) => {
        latestSession = s;
      },
      onLedgerMaybeChanged: () => {},
    });

    const before = ledger.getPeriodSummary('asha-tea', 'today').salesTotal;
    await ctrl.startCall({ vendorId: 'asha-tea', initialLanguage: 'en-IN' });
    assert.equal(ctrl.micPermission, 'denied');
    assert.ok(micUpdates.some((m) => m.kind === 'denied'));

    await ctrl.sendTurn({ dtmf: '1' });
    await ctrl.sendTurn({ text: 'Sale, ₹35, cash' });
    await ctrl.sendTurn({ dtmf: '1' });
    assert.equal(ledger.getPeriodSummary('asha-tea', 'today').salesTotal, before + 35);

    await ctrl.endCall();
    assert.equal(latestSession.state, 'ENDED');
    assert.equal(latestSession.listeningActive, false);
  });

  it('runs microphone hardware diagnostic and exercises speech recognition lifecycle safely', async () => {
    const { invoke } = setupApp();
    const callDemoSource = fs.readFileSync(path.join(__dirname, '../src/public/callDemo.js'), 'utf8');

    let streamTracksStopped = false;
    let recognitionStarted = false;
    let recognitionAborted = false;
    const listeningStates = [];
    const liveTranscripts = [];
    const audioLevels = [];
    let agentSpeakingStates = [];

    // Mock Web Speech Recognition class
    class MockSpeechRecognition {
      constructor() {
        this.lang = 'en-IN';
        this.interimResults = false;
        this.onstart = null;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
      }
      start() {
        recognitionStarted = true;
        if (this.onstart) this.onstart();
      }
      abort() {
        recognitionAborted = true;
        if (this.onend) this.onend();
      }
      stop() {
        if (this.onend) this.onend();
      }
    }

    const sandbox = {
      window: {
        SpeechRecognition: MockSpeechRecognition,
        speechSynthesis: {
          speak(utter) {
            if (utter.onstart) utter.onstart();
            if (utter.onend) utter.onend();
          },
          cancel() {},
          getVoices() {
            return [{ lang: 'en-IN' }, { lang: 'hi-IN' }];
          },
        },
      },
      navigator: {
        mediaDevices: {
          async getUserMedia() {
            return {
              getTracks() {
                return [{
                  label: 'Realtek High Definition Audio',
                  stop() { streamTracksStopped = true; },
                }];
              },
              getAudioTracks() {
                return [{
                  label: 'Realtek High Definition Audio',
                  stop() { streamTracksStopped = true; },
                }];
              },
            };
          },
          async enumerateDevices() {
            return [
              { kind: 'audioinput', label: 'Realtek High Definition Audio' },
            ];
          },
        },
      },
      fetch: (url, opts) => invoke(url, opts),
      console,
      setTimeout,
      clearTimeout,
    };
    sandbox.window.navigator = sandbox.navigator;

    vm.runInNewContext(callDemoSource, sandbox);
    const BrowserCallController = sandbox.window.BrowserCallController;

    const micStatuses = [];
    const ctrl = new BrowserCallController({
      sarvamConfigured: false,
      onMicStatus: (kind, msg) => micStatuses.push({ kind, msg }),
      onMicListening: (isListening) => listeningStates.push(isListening),
      onLiveTranscript: (txt) => liveTranscripts.push(txt),
      onAudioLevel: (lvl) => audioLevels.push(lvl),
      onAgentSpeaking: (spk) => agentSpeakingStates.push(spk),
      onSessionUpdate: () => {},
      onLedgerMaybeChanged: () => {},
    });

    // 1. Test Hardware Diagnostic
    const diag = await ctrl.testMicHardware();
    assert.equal(diag.ok, true);
    assert.match(diag.deviceLabel, /Realtek/);
    assert.equal(diag.hasSpeechRecognition, true);
    assert.equal(streamTracksStopped, true);

    // 2. Start Call and test mic permission granted
    const session = await ctrl.startCall({ vendorId: 'asha-tea', initialLanguage: 'en-IN' });
    assert.equal(ctrl.active, true);
    assert.equal(ctrl.micPermission, 'granted');

    // 3. Start listening and test interim/final speech recognition
    await ctrl.listenOnce();
    assert.equal(recognitionStarted, true);
    assert.ok(listeningStates.includes(true));

    // Simulate speech recognition results
    const mockRec = ctrl.recognition;
    assert.ok(mockRec);

    // Interim result
    mockRec.onresult({
      resultIndex: 0,
      results: [
        Object.assign([{ transcript: 'Sale 50' }], { isFinal: false }),
      ],
    });
    assert.ok(liveTranscripts.includes('Sale 50'));

    // Final result
    await mockRec.onresult({
      resultIndex: 0,
      results: [
        Object.assign([{ transcript: 'Sale 50 cash', confidence: 0.95 }], { isFinal: true }),
      ],
    });

    // 4. Test error handling for no-speech and network
    const errorStatuses = [];
    ctrl.callbacks.onMicStatus = (kind, msg) => errorStatuses.push({ kind, msg });
    
    // Simulate no-speech error
    await ctrl.listenOnce();
    const activeRec = ctrl.recognition;
    assert.ok(activeRec && typeof activeRec.onerror === 'function');
    activeRec.onerror({ error: 'no-speech' });
    activeRec.onend(); // Browser always fires onend after error
    assert.ok(errorStatuses.some((e) => e.kind === 'warn' && e.msg.includes('No speech detected')));

    // Simulate network error
    await ctrl.listenOnce();
    const netRec = ctrl.recognition;
    assert.ok(netRec && typeof netRec.onerror === 'function');
    netRec.onerror({ error: 'network' });
    netRec.onend();
    assert.ok(errorStatuses.some((e) => e.kind === 'warn' && e.msg.includes('network error')));

    // 5. Test clean stop & end
    ctrl.stopListening();
    assert.equal(ctrl.isListening, false);
    await ctrl.endCall();
    assert.equal(ctrl.active, false);
  });
});

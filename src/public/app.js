const state = {
  vendorId: 'asha-tea',
  vendors: [],
  status: null,
  dashboard: null,
  reportPeriod: 'today',
  hideUdhaarBalances: false,
  sarvamConfigured: false,
  simulatedTimeOffsetMs: 0,
};

function getEffectiveTime() {
  return new Date(Date.now() + state.simulatedTimeOffsetMs);
}

function fmtRs(n) {
  const num = Number(n || 0);
  return `₹${Number.isInteger(num) ? num : num.toFixed(2)}`;
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showBanner(msg, type = 'success') {
  const el = document.getElementById('global-banner');
  el.textContent = msg;
  el.className = `banner ${type}`;
  if (type === 'success') {
    setTimeout(() => {
      if (el.textContent === msg) el.className = 'banner hidden';
    }, 5000);
  }
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  document.getElementById(`tab-${tabName}`)?.classList.add('active');

  document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  if (tabName === 'tests') loadTestResults();
  if (tabName === 'reports') loadReport();
}

// --- Browser Call Controller ---
const callCtrl = new window.BrowserCallController({
  sarvamConfigured: false,
  onMicStatus(kind, message) {
    const bar = document.getElementById('mic-status-bar');
    if (bar) {
      bar.innerHTML = `<strong>Mic status (${escapeHtml(kind)}):</strong> ${escapeHtml(message)}`;
    }
  },
  onMicListening(isListening) {
    const btn = document.getElementById('mic-listen-btn');
    const levelContainer = document.getElementById('audio-level-container');
    if (btn) {
      if (isListening) {
        btn.className = 'btn btn-primary btn-lg btn-listening';
        btn.innerHTML = '🔴 Listening... (Tap to stop / send)';
        levelContainer?.classList.add('active');
      } else {
        btn.className = 'btn btn-primary btn-lg';
        btn.innerHTML = '🎙️ Tap to Speak';
        levelContainer?.classList.remove('active');
        const levelBar = document.getElementById('audio-level-bar');
        if (levelBar) levelBar.style.width = '0%';
      }
    }
  },
  onLiveTranscript(text) {
    const el = document.getElementById('live-speech-preview');
    if (!el) return;
    if (text) {
      el.textContent = `Hearing: "${text}"`;
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  },
  onAudioLevel(levelPercent) {
    const bar = document.getElementById('audio-level-bar');
    if (bar) {
      bar.style.width = `${Math.min(100, Math.max(0, levelPercent))}%`;
    }
  },
  onAgentSpeaking(isSpeaking) {
    const notice = document.getElementById('agent-speaking-notice');
    if (notice) {
      if (isSpeaking) {
        notice.classList.remove('hidden');
      } else {
        notice.classList.add('hidden');
      }
    }
  },
  onSessionUpdate(session) {
    const consoleEl = document.getElementById('call-console');
    consoleEl.classList.remove('hidden');
    // Scroll call console into view smoothly
    consoleEl.scrollIntoView({ behavior: 'smooth', block: 'start' });

    document.getElementById('call-vendor-heading').textContent = `Simulated Call — ${session.vendorName}`;

    const listenPill = document.getElementById('listening-indicator');
    const listenText = document.getElementById('listening-text');
    if (session.listeningActive) {
      listenPill.className = 'listening-pill active';
      listenText.textContent = `Listening active (${session.language})`;
    } else {
      listenPill.className = 'listening-pill off';
      listenText.textContent = 'Listening stopped (call ended)';
    }

    const slowerBtn = document.getElementById('toggle-slower-btn');
    slowerBtn.textContent = session.slowerVoice ? '🐢 Slower: ON (#)' : '🐢 Slower (#)';

    const box = document.getElementById('call-transcript');
    box.innerHTML = session.transcript
      .map(
        (m) => `
        <div class="msg chat-bubble ${m.speaker === 'agent' ? 'agent' : 'caller'}">
          <div class="msg-speaker" style="font-size:0.75rem;font-weight:700;opacity:0.8;margin-bottom:4px;">${m.speaker === 'agent' ? 'Boli Ledger' : 'You'}</div>
          <div>${escapeHtml(m.text)}</div>
        </div>`
      )
      .join('');
    box.scrollTop = box.scrollHeight;
  },
  onLedgerMaybeChanged() {
    refreshDashboard();
  },
});

async function loadInitial() {
  const [statusData, vendorsData] = await Promise.all([api('/api/status'), api('/api/vendors')]);
  state.status = statusData;
  state.vendors = vendorsData.vendors;
  state.sarvamConfigured = Boolean(statusData.speech?.sarvamConfigured);
  callCtrl.callbacks.sarvamConfigured = state.sarvamConfigured;

  const vendorSelect = document.getElementById('vendor-select');
  vendorSelect.innerHTML = state.vendors
    .map((v) => `<option value="${escapeHtml(v.id)}">${escapeHtml(v.name)} (${escapeHtml(v.owner_name)})</option>`)
    .join('');
  vendorSelect.value = state.vendorId;

  renderConnectionStatus();
  await refreshDashboard();
  await loadTestResults();
}

function renderConnectionStatus() {
  const s = state.status;
  if (!s) return;

  const pill = document.getElementById('connection-pill');
  const homeBox = document.getElementById('home-phone-box');

  if (s.realPhoneReady && s.assignedPhoneNumber) {
    pill.className = 'status-pill real';
    pill.textContent = `Live Phone Ready — ${s.assignedPhoneNumber}`;
    homeBox.innerHTML = `
      <strong>Call Boli Ledger directly:</strong>
      <div style="font-size:1.35rem;font-weight:800;margin:4px 0;">${escapeHtml(s.assignedPhoneNumber)}</div>
      <div class="small-note">Powered by ${escapeHtml(s.telephony.provider)} + ${escapeHtml(s.speech.provider)}. Confirmed entries save straight to this shop's ledger.</div>
    `;
  } else {
    pill.className = 'status-pill demo';
    pill.textContent = 'Demo mode — not connected to a phone number';
    homeBox.innerHTML = `
      <strong>Demo mode — not connected to a phone number</strong>
      <div class="small-note">
        No real telephony number is provisioned yet. Use <strong>Start demo call</strong> below to test the full voice &amp; keypad conversation in your browser.
        See <em>Settings &amp; Setup</em> to connect Exotel and Sarvam AI.
      </div>
    `;
  }

  document.getElementById('reminder-provider-note').textContent = s.outboundReminders.note;

  // Admin setup panel
  const adminEl = document.getElementById('admin-setup-status');
  const missingExotel = s.telephony.missingEnvVars || [];
  const missingSarvam = s.speech.missingEnvVars || [];
  adminEl.innerHTML = `
    <div class="ledger-list">
      <div class="ledger-row ${s.realPhoneReady ? '' : 'warning'}">
        <div>
          <div class="ledger-row-title">Telephony (${escapeHtml(s.telephony.provider)})</div>
          <div class="ledger-row-meta">
            ${s.realPhoneReady
              ? `Connected to ${escapeHtml(s.assignedPhoneNumber)}`
              : `Not configured. Missing server env vars: <code>${escapeHtml(missingExotel.join(', '))}</code>`}
          </div>
          <div class="ledger-row-meta">Inbound webhook: <code>${escapeHtml(s.telephony.webhookPath)}</code></div>
        </div>
        <span class="badge ${s.telephony.configured ? 'pass' : 'warn'}">${s.telephony.configured ? 'Configured' : 'Demo Only'}</span>
      </div>

      <div class="ledger-row ${s.speech.sarvamConfigured ? '' : 'warning'}">
        <div>
          <div class="ledger-row-title">Speech &amp; Voice (${escapeHtml(s.speech.provider)})</div>
          <div class="ledger-row-meta">
            ${s.speech.sarvamConfigured
              ? 'Server-side Sarvam speech API configured.'
              : `Using Browser Web Speech API in demo. Missing server env var: <code>${escapeHtml(missingSarvam.join(', '))}</code>`}
          </div>
        </div>
        <span class="badge ${s.speech.sarvamConfigured ? 'pass' : 'warn'}">${s.speech.sarvamConfigured ? 'Configured' : 'Browser Demo'}</span>
      </div>

      <div class="ledger-row">
        <div>
          <div class="ledger-row-title">Ledger Database</div>
          <div class="ledger-row-meta">${escapeHtml(s.database.engine)}</div>
        </div>
        <span class="badge pass">Ready</span>
      </div>

      <div class="ledger-row">
        <div>
          <div class="ledger-row-title">Outbound Reminders</div>
          <div class="ledger-row-meta">${escapeHtml(s.outboundReminders.note)}</div>
        </div>
        <span class="badge ${s.outboundReminders.configured ? 'pass' : 'warn'}">${s.outboundReminders.configured ? 'Enabled' : 'Website & Call Only'}</span>
      </div>
    </div>
    <p class="small-note mt-sm">${s.setupNotes.map((n) => escapeHtml(n)).join(' ')}</p>
  `;

  // Supported languages dropdown & honest capability table
  const caps = callCtrl.getDetectedSpeechCapabilities();
  const langs = (s.languages || []).filter(
    (l) => s.speech.sarvamConfigured || caps.supportedLanguages.includes(l.code)
  );
  const langSelect = document.getElementById('settings-language-select');
  langSelect.innerHTML = langs
    .map((l) => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.name)} (${escapeHtml(l.nativeName)})</option>`)
    .join('');

  document.getElementById('supported-languages-table').innerHTML = `
    <div class="small-note"><strong>Currently available call languages (${langs.length}):</strong></div>
    <div class="ledger-list mt-sm">
      ${langs
        .map(
          (l) => `
        <div class="ledger-row">
          <div>
            <div class="ledger-row-title">${escapeHtml(l.name)} (${escapeHtml(l.nativeName)})</div>
            <div class="ledger-row-meta">Code: ${escapeHtml(l.code)} • Keypad option: ${escapeHtml(l.dtmfKey)}</div>
          </div>
          <span class="badge pass">${s.speech.sarvamConfigured ? 'Sarvam STT+TTS' : 'Demo Ready'}</span>
        </div>`
        )
        .join('')}
    </div>
  `;
}

async function refreshDashboard() {
  const data = await api(`/api/dashboard?vendorId=${encodeURIComponent(state.vendorId)}`);
  state.dashboard = data;

  document.getElementById('settings-language-select').value = data.vendor.preferred_language || 'en-IN';
  document.getElementById('settings-slower-checkbox').checked = Boolean(data.vendor.slower_voice);

  renderDashboard();
  renderSales();
  renderExpenses();
  renderStock();
  renderUdhaar();
  renderReminders();
  renderAudit();
  if (document.getElementById('tab-reports').classList.contains('active')) {
    await loadReport();
  }
}

function renderDashboard() {
  const d = state.dashboard;
  const t = d.today;
  document.getElementById('dashboard-shop-title').textContent = `${d.vendor.name} — Today`;

  document.getElementById('dashboard-cards').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">Today's Recorded Sales</div>
      <div class="stat-value">${fmtRs(t.salesTotal)}</div>
      <div class="stat-sub">${t.salesCount} sale(s) recorded</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Today's Recorded Expenses</div>
      <div class="stat-value">${fmtRs(t.expensesTotal)}</div>
      <div class="stat-sub">${t.expensesCount} expense(s) recorded</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Recorded Cash</div>
      <div class="stat-value">${fmtRs(t.cashTotal)}</div>
      <div class="stat-sub">Vendor-recorded — not payment-verified</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Recorded UPI</div>
      <div class="stat-value">${fmtRs(t.upiTotal)}</div>
      <div class="stat-sub">Vendor-recorded — not payment-verified</div>
    </div>
  `;

  // Recent sales & expenses combined
  const combined = [
    ...d.sales.map((s) => ({ kind: 'Sale', title: `${s.quantity} × ${s.item} (${s.payment_type.toUpperCase()})`, amount: s.amount, createdAt: s.created_at })),
    ...d.expenses.map((e) => ({ kind: 'Expense', title: `${e.item} (${e.category})`, amount: e.amount, createdAt: e.created_at })),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 7);

  document.getElementById('dashboard-recent').innerHTML = combined.length
    ? `<div class="ledger-list">${combined
        .map(
          (r) => `
          <div class="ledger-row">
            <div>
              <div class="ledger-row-title"><span class="badge">${r.kind}</span> ${escapeHtml(r.title)}</div>
              <div class="ledger-row-meta">${fmtDate(r.createdAt)}</div>
            </div>
            <div class="amount-tag">${fmtRs(r.amount)}</div>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">No entries yet today.</p>';

  // Stock warnings
  const low = d.stock.filter((i) => i.isLowStock);
  document.getElementById('dashboard-stock-warnings').innerHTML = low.length
    ? `<div class="ledger-list">${low
        .map(
          (i) => `
          <div class="ledger-row warning">
            <div>
              <div class="ledger-row-title">⚠️ ${escapeHtml(i.item_name)}</div>
              <div class="ledger-row-meta">Only ${i.quantity} ${escapeHtml(i.unit)} left (alert at ${i.low_stock_threshold})</div>
            </div>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">All tracked stock items are above their warning level.</p>';

  // Udhaar summary
  const debtors = d.udhaarAccounts.filter((a) => Number(a.balance) > 0);
  const mask = state.hideUdhaarBalances;
  document.getElementById('dash-udhaar-privacy-btn').textContent = mask ? '👁️ Show amounts' : '👁️ Hide amounts';
  document.getElementById('dashboard-udhaar').innerHTML = debtors.length
    ? `<div class="ledger-list">${debtors
        .map(
          (a) => `
          <div class="ledger-row">
            <div class="ledger-row-title">${escapeHtml(a.nickname)}</div>
            <div class="amount-tag">${mask ? '₹ •••' : fmtRs(a.balance)}</div>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">No outstanding customer credit.</p>';

  // Reminders
  const pendingRem = d.reminders.filter((r) => !r.completed).slice(0, 4);
  document.getElementById('dashboard-reminders').innerHTML = pendingRem.length
    ? `<div class="ledger-list">${pendingRem
        .map(
          (r) => `
          <div class="ledger-row">
            <div>
              <div class="ledger-row-title">${escapeHtml(r.title)}</div>
              <div class="ledger-row-meta">Due: ${fmtDate(r.due_at)}</div>
            </div>
            <span class="badge">${escapeHtml(r.category)}</span>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">No pending reminders.</p>';
}

function renderSales() {
  const sales = state.dashboard.sales;
  const el = document.getElementById('sales-list');
  el.innerHTML = `<h3>Recorded Sales (${sales.length})</h3>` + (sales.length
    ? `<div class="ledger-list">${sales
        .map(
          (s) => `
          <div class="ledger-row">
            <div>
              <div class="ledger-row-title">${s.quantity} ${escapeHtml(s.unit || 'pcs')} × ${escapeHtml(s.item)} <span class="badge">${escapeHtml(s.payment_type.toUpperCase())}</span></div>
              <div class="ledger-row-meta">${fmtDate(s.created_at)} • Source: ${escapeHtml(s.source)}${s.unit_cost !== null ? ` • Unit cost ₹${s.unit_cost}` : ''}</div>
            </div>
            <div class="ledger-row-actions">
              <span class="amount-tag">${fmtRs(s.amount)}</span>
              <button class="btn btn-secondary btn-sm" onclick="editSalePrompt(${s.id})">Edit</button>
              <button class="btn btn-danger btn-sm" onclick="deleteSale(${s.id})">Delete</button>
            </div>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">No sales recorded yet.</p>');
}

function renderExpenses() {
  const expenses = state.dashboard.expenses;
  const total = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
  document.getElementById('expenses-total-note').textContent = `Total recorded expenses: ${fmtRs(total)}`;

  const el = document.getElementById('expenses-list');
  el.innerHTML = `<h3>Recorded Expenses (${expenses.length})</h3>` + (expenses.length
    ? `<div class="ledger-list">${expenses
        .map(
          (e) => `
          <div class="ledger-row">
            <div>
              <div class="ledger-row-title">${escapeHtml(e.item)} <span class="badge">${escapeHtml(e.category)}</span></div>
              <div class="ledger-row-meta">${fmtDate(e.created_at)} • Source: ${escapeHtml(e.source)}</div>
            </div>
            <div class="ledger-row-actions">
              <span class="amount-tag">${fmtRs(e.amount)}</span>
              <button class="btn btn-secondary btn-sm" onclick="editExpensePrompt(${e.id})">Edit</button>
              <button class="btn btn-danger btn-sm" onclick="deleteExpense(${e.id})">Delete</button>
            </div>
          </div>`
        )
        .join('')}</div>`
    : '<p class="small-note">No expenses recorded yet.</p>');
}

function renderStock() {
  const stock = state.dashboard.stock;
  const movements = state.dashboard.stockMovements;

  document.getElementById('stock-list').innerHTML =
    `<h3>Current Stock (${stock.length} items)</h3>` +
    (stock.length
      ? `<div class="ledger-list">${stock
          .map(
            (i) => `
            <div class="ledger-row ${i.isLowStock ? 'warning' : ''}">
              <div>
                <div class="ledger-row-title">${escapeHtml(i.item_name)} ${i.isLowStock ? '<span class="badge warn">Low stock</span>' : ''}</div>
                <div class="ledger-row-meta">Alert threshold: ${i.low_stock_threshold} ${escapeHtml(i.unit)}${i.unit_cost !== null ? ` • Known unit cost: ₹${i.unit_cost}` : ''}</div>
              </div>
              <div class="ledger-row-actions">
                <span class="amount-tag">${i.quantity} ${escapeHtml(i.unit)}</span>
                <button class="btn btn-secondary btn-sm" onclick="editStockPrompt(${i.id})">Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteStock(${i.id})">Delete</button>
              </div>
            </div>`
          )
          .join('')}</div>`
      : '<p class="small-note">No stock items yet.</p>');

  document.getElementById('stock-movements-list').innerHTML =
    `<h3>Recent Stock Changes</h3>` +
    (movements.length
      ? `<div class="ledger-list">${movements
          .map(
            (m) => `
            <div class="ledger-row">
              <div>
                <div class="ledger-row-title">${escapeHtml(m.item_name)} (${m.delta > 0 ? `+${m.delta}` : m.delta})</div>
                <div class="ledger-row-meta">${escapeHtml(m.reason)} • ${fmtDate(m.created_at)}</div>
              </div>
            </div>`
          )
          .join('')}</div>`
      : '<p class="small-note">No stock changes recorded.</p>');
}

function renderUdhaar() {
  const accounts = state.dashboard.udhaarAccounts;
  const txs = state.dashboard.udhaarTransactions;
  const mask = state.hideUdhaarBalances;
  document.getElementById('udhaar-privacy-btn').textContent = mask ? '👁️ Show balances' : '👁️ Hide balances';

  document.getElementById('udhaar-accounts-list').innerHTML =
    `<h3>Customer Balances (${accounts.length})</h3>` +
    (accounts.length
      ? `<div class="ledger-list">${accounts
          .map(
            (a) => `
            <div class="ledger-row">
              <div>
                <div class="ledger-row-title">${escapeHtml(a.nickname)}</div>
                <div class="ledger-row-meta">${escapeHtml(a.note || 'Private customer record')} • Updated ${fmtDate(a.updated_at)}</div>
              </div>
              <div class="ledger-row-actions">
                <span class="amount-tag">${mask ? '₹ •••' : fmtRs(a.balance)}</span>
                <button class="btn btn-secondary btn-sm" onclick="editUdhaarPrompt(${a.id})">Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteUdhaarAccount(${a.id})">Delete</button>
              </div>
            </div>`
          )
          .join('')}</div>`
      : '<p class="small-note">No customer udhaar records yet.</p>');

  document.getElementById('udhaar-tx-list').innerHTML =
    `<h3>Udhaar Credit &amp; Repayments</h3>` +
    (txs.length
      ? `<div class="ledger-list">${txs
          .map(
            (t) => `
            <div class="ledger-row">
              <div>
                <div class="ledger-row-title">${escapeHtml(t.nickname)} <span class="badge">${t.tx_type === 'credit' ? 'Credit added' : 'Repaid'}</span></div>
                <div class="ledger-row-meta">${fmtDate(t.created_at)} ${t.note ? `• ${escapeHtml(t.note)}` : ''}</div>
              </div>
              <div class="ledger-row-actions">
                <span class="amount-tag">${mask ? '₹ •••' : fmtRs(t.amount)}</span>
                <button class="btn btn-danger btn-sm" onclick="deleteUdhaarTx(${t.id})">Delete</button>
              </div>
            </div>`
          )
          .join('')}</div>`
      : '<p class="small-note">No udhaar transactions yet.</p>');
}

async function loadReport() {
  const { report } = await api(`/api/reports?vendorId=${encodeURIComponent(state.vendorId)}&period=${state.reportPeriod}`);
  const el = document.getElementById('reports-content');
  const title = report.period === 'week'
    ? (report.weekRange ? `This Week (Mon ${report.weekRange.startDateDisplay} – Sun ${report.weekRange.endDateDisplay})` : 'This Week')
    : 'Today';

  el.innerHTML = `
    <h3>${title} Summary</h3>
    <div class="summary-grid mt-sm">
      <div class="stat-card">
        <div class="stat-label">Recorded Sales</div>
        <div class="stat-value">${fmtRs(report.salesTotal)}</div>
        <div class="stat-sub">${report.salesCount} sale(s)</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Recorded Expenses</div>
        <div class="stat-value">${fmtRs(report.expensesTotal)}</div>
        <div class="stat-sub">${report.expensesCount} expense(s)</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Recorded Cash</div>
        <div class="stat-value">${fmtRs(report.cashTotal)}</div>
        <div class="stat-sub">${escapeHtml(report.paymentTotalsNote)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Recorded UPI &amp; Other</div>
        <div class="stat-value">${fmtRs(report.upiTotal + report.otherTotal)}</div>
        <div class="stat-sub">UPI: ${fmtRs(report.upiTotal)} • Other: ${fmtRs(report.otherTotal)} (Not verified)</div>
      </div>
    </div>

    <div class="ledger-list mt-md">
      <div class="ledger-row">
        <div>
          <div class="ledger-row-title">Stock Movement (Grouped by Product &amp; Unit)</div>
          <div class="ledger-row-meta">
            ${
              report.stock.movementsByUnit && Object.keys(report.stock.movementsByUnit).length > 0
                ? Object.values(report.stock.movementsByUnit)
                    .map((m) => `${escapeHtml(m.itemName)}: +${m.added} / -${m.sold} ${escapeHtml(m.unit)}`)
                    .join(' • ') + ` • Low-stock items: ${report.stock.lowStockCount}`
                : `Low-stock items: ${report.stock.lowStockCount}`
            }
          </div>
        </div>
      </div>
      <div class="ledger-row">
        <div>
          <div class="ledger-row-title">Outstanding Udhaar</div>
          <div class="ledger-row-meta">${report.udhaar.debtorCount} customer(s) owe a total of ${fmtRs(report.udhaar.outstandingTotal)}</div>
        </div>
      </div>
      <div class="ledger-row ${report.estimatedProfit ? '' : 'warning'}">
        <div>
          <div class="ledger-row-title">Estimated Gross Profit (Only when item cost is known)</div>
          <div class="ledger-row-meta">
            ${report.estimatedProfit
              ? `<strong>Estimate: ${fmtRs(report.estimatedProfit.amount)}</strong> — ${escapeHtml(report.estimatedProfit.note)} Note: Sales minus expenses is NOT treated as profit.`
              : 'Not calculated because unit cost (COGS) is not entered for these sales. Boli Ledger never labels Sales minus Expenses as profit.'}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderReminders() {
  const reminders = state.dashboard.reminders;
  const nowIso = getEffectiveTime().toISOString();
  
  // Check due reminders and surface in-app alert
  const duePending = reminders.filter((r) => !r.completed && r.due_at <= nowIso);
  const alertEl = document.getElementById('in-app-reminder-alert');
  if (alertEl) {
    if (duePending.length > 0) {
      alertEl.classList.remove('hidden');
      alertEl.innerHTML = `
        <strong>⏰ In-App Alert: ${duePending.length} reminder(s) are due!</strong>
        <ul style="margin:4px 0 0;padding-left:18px;">
          ${duePending.map((r) => `<li><strong>${escapeHtml(r.title)}</strong> (Due: ${fmtDate(r.due_at)})</li>`).join('')}
        </ul>
      `;
      // Trigger native browser notification if permission granted
      if ('Notification' in window && Notification.permission === 'granted') {
        duePending.forEach((r) => {
          new Notification('Boli Ledger Reminder Due', {
            body: `${r.title} is due!`,
            icon: '/favicon.ico',
          });
        });
      }
    } else {
      alertEl.classList.add('hidden');
    }
  }

  // Update test clock badge
  const clockBadge = document.getElementById('test-clock-badge');
  if (clockBadge) {
    if (state.simulatedTimeOffsetMs === 0) {
      clockBadge.textContent = 'Real-time';
      clockBadge.className = 'badge';
    } else {
      const hoursForward = Math.round(state.simulatedTimeOffsetMs / (3600 * 1000));
      clockBadge.textContent = `Simulated: +${hoursForward}h (${fmtDate(nowIso)})`;
      clockBadge.className = 'badge warn';
    }
  }

  document.getElementById('reminders-list').innerHTML =
    `<h3>Reminders (${reminders.length})</h3>` +
    (reminders.length
      ? `<div class="ledger-list">${reminders
          .map((r) => {
            const isDue = !r.completed && r.due_at <= nowIso;
            return `
            <div class="ledger-row ${isDue ? 'warning' : ''}">
              <div>
                <div class="ledger-row-title">
                  ${r.completed ? '✅ ' : isDue ? '⏰ DUE: ' : ''}${escapeHtml(r.title)}
                  <span class="badge">${escapeHtml(r.category)}</span>
                </div>
                <div class="ledger-row-meta">Due: ${fmtDate(r.due_at)} • Timezone: ${escapeHtml(r.timezone || 'Asia/Kolkata')} • ${r.completed ? 'Completed' : 'Pending'}</div>
              </div>
              <div class="ledger-row-actions">
                <button class="btn btn-secondary btn-sm" onclick="toggleReminder(${r.id}, ${r.completed ? 0 : 1})">
                  ${r.completed ? 'Reopen' : 'Mark Done'}
                </button>
                <button class="btn btn-secondary btn-sm" onclick="editReminderPrompt(${r.id})">Edit</button>
                <button class="btn btn-danger btn-sm" onclick="deleteReminder(${r.id})">Delete</button>
              </div>
            </div>`;
          })
          .join('')}</div>`
      : '<p class="small-note">No reminders yet.</p>');
}

function renderAudit() {
  const logs = state.dashboard.auditLogs;
  document.getElementById('audit-list').innerHTML =
    `<h3>Audit &amp; Correction Log (${logs.length})</h3>` +
    (logs.length
      ? `<div class="ledger-list">${logs
          .map(
            (l) => `
            <div class="ledger-row">
              <div>
                <div class="ledger-row-title"><span class="badge">${escapeHtml(l.action.toUpperCase())}</span> ${escapeHtml(l.summary)}</div>
                <div class="ledger-row-meta">${fmtDate(l.created_at)} • Entity: ${escapeHtml(l.entity_type)} • Source: ${escapeHtml(l.source)}</div>
              </div>
            </div>`
          )
          .join('')}</div>`
      : '<p class="small-note">No history entries yet.</p>');
}

async function loadTestResults() {
  const data = await api('/api/tests/results');
  const el = document.getElementById('tests-checklist-panel');
  if (!data.tests || data.tests.length === 0) {
    el.innerHTML = `<p>${escapeHtml(data.note || 'No automated test run recorded yet. Click "Run Automated Tests" above.')}</p>`;
    return;
  }

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <strong>Last executed:</strong> ${fmtDate(data.ranAt)}
        <span class="badge ${data.summary.failed === 0 ? 'pass' : 'fail'}">
          ${data.summary.passed}/${data.summary.total} passed (${data.summary.failed} failed)
        </span>
      </div>
    </div>
    <div class="ledger-list mt-sm">
      ${data.tests
        .map(
          (t) => `
          <div class="ledger-row">
            <div>
              <div class="ledger-row-title">${escapeHtml(t.name)}</div>
              <div class="ledger-row-meta">${escapeHtml(t.suite || '')} • ${t.durationMs ?? 0}ms${t.error ? ` • Error: ${escapeHtml(t.error)}` : ''}</div>
            </div>
            <span class="badge ${t.status === 'pass' ? 'pass' : 'fail'}">${t.status === 'pass' ? 'PASS' : 'FAIL'}</span>
          </div>`
        )
        .join('')}
    </div>
  `;
}

// --- CRUD Action Helpers ---
window.editSalePrompt = async (id) => {
  const s = state.dashboard.sales.find((x) => x.id === id);
  if (!s) return;
  const amount = prompt(`Edit sale amount (₹) for ${s.item}:`, s.amount);
  if (amount === null) return;
  const paymentType = prompt('Payment type (cash, upi, other):', s.payment_type);
  if (paymentType === null) return;
  try {
    await api(`/api/sales/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ amount: Number(amount), paymentType }),
    });
    showBanner('Sale updated.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.deleteSale = async (id) => {
  try {
    await api(`/api/sales/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Sale deleted and logged in History.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.editExpensePrompt = async (id) => {
  const e = state.dashboard.expenses.find((x) => x.id === id);
  if (!e) return;
  const amount = prompt(`Edit expense amount (₹) for ${e.item}:`, e.amount);
  if (amount === null) return;
  try {
    await api(`/api/expenses/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ amount: Number(amount) }),
    });
    showBanner('Expense updated.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.deleteExpense = async (id) => {
  try {
    await api(`/api/expenses/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Expense deleted and logged in History.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.editStockPrompt = async (id) => {
  const i = state.dashboard.stock.find((x) => x.id === id);
  if (!i) return;
  const qty = prompt(`New stock quantity for ${i.item_name}:`, i.quantity);
  if (qty === null) return;
  const threshold = prompt(`Low-stock warning threshold for ${i.item_name}:`, i.low_stock_threshold);
  if (threshold === null) return;
  try {
    await api(`/api/stock/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity: Number(qty), lowStockThreshold: Number(threshold) }),
    });
    showBanner('Stock updated.');
    await refreshDashboard();
  } catch (err) {
    if (err.code === 'NEGATIVE_STOCK_CONFIRMATION_REQUIRED') {
      if (confirm(`${err.message}\n\nClick OK to allow negative stock.`)) {
        await api(`/api/stock/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity: Number(qty), lowStockThreshold: Number(threshold), allowNegative: true }),
        });
        showBanner('Stock updated below zero.');
        await refreshDashboard();
      }
      return;
    }
    showBanner(err.message, 'error');
  }
};

window.deleteStock = async (id) => {
  try {
    await api(`/api/stock/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Stock item deleted.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.editUdhaarPrompt = async (id) => {
  const a = state.dashboard.udhaarAccounts.find((x) => x.id === id);
  if (!a) return;
  const balance = prompt(`Edit balance (₹) for ${a.nickname}:`, a.balance);
  if (balance === null) return;
  try {
    await api(`/api/udhaar/accounts/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ balance: Number(balance) }),
    });
    showBanner('Udhaar account updated.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.deleteUdhaarAccount = async (id) => {
  try {
    await api(`/api/udhaar/accounts/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Customer udhaar account deleted.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.deleteUdhaarTx = async (id) => {
  try {
    await api(`/api/udhaar/transactions/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Udhaar transaction deleted and balance adjusted.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.toggleReminder = async (id, completed) => {
  try {
    await api(`/api/reminders/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: Boolean(completed) }),
    });
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.editReminderPrompt = async (id) => {
  const r = state.dashboard.reminders.find((x) => x.id === id);
  if (!r) return;
  const title = prompt('Edit reminder text:', r.title);
  if (title === null) return;
  try {
    await api(`/api/reminders/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    showBanner('Reminder updated.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

window.deleteReminder = async (id) => {
  try {
    await api(`/api/reminders/${id}?vendorId=${encodeURIComponent(state.vendorId)}`, { method: 'DELETE' });
    showBanner('Reminder deleted.');
    await refreshDashboard();
  } catch (err) {
    showBanner(err.message, 'error');
  }
};

// --- Event Listeners ---
document.addEventListener('DOMContentLoaded', () => {
  // Set default due date in reminder form to tomorrow 9am
  const dueInput = document.querySelector('#add-reminder-form input[name="dueAt"]');
  if (dueInput) {
    const tmr = new Date(Date.now() + 24 * 3600 * 1000);
    tmr.setHours(9, 0, 0, 0);
    const localIso = new Date(tmr.getTime() - tmr.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    dueInput.value = localIso;
  }

  document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jump));
  });

  document.getElementById('vendor-select').addEventListener('change', async (e) => {
    state.vendorId = e.target.value;
    await refreshDashboard();
    showBanner(`Switched shop to ${state.dashboard.vendor.name}.`);
  });

  // Start / Control Browser Demo Call
  const startBtn = document.getElementById('start-demo-call-btn');
  startBtn.addEventListener('click', async () => {
    if (callCtrl.active) {
      document.getElementById('call-console')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    startBtn.disabled = true;
    const origText = startBtn.innerHTML;
    startBtn.textContent = '📞 Connecting...';
    try {
      await callCtrl.startCall({
        vendorId: state.vendorId,
        initialLanguage: state.dashboard?.vendor?.preferred_language || 'en-IN',
      });
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      startBtn.disabled = false;
      startBtn.innerHTML = origText;
    }
  });

  document.getElementById('end-call-btn').addEventListener('click', () => callCtrl.endCall());
  document.getElementById('mic-listen-btn').addEventListener('click', () => callCtrl.listenOnce());

  // Microphone Hardware Diagnostics Test
  document.getElementById('test-mic-btn')?.addEventListener('click', async () => {
    const panel = document.getElementById('mic-test-panel');
    const content = document.getElementById('mic-test-content');
    if (!panel || !content) return;
    panel.classList.remove('hidden');
    content.innerHTML = '<div style="font-weight:700;color:var(--primary);">🎤 Listening for 2 seconds to check audio input levels and devices... Speak into your mic now!</div>';
    try {
      const result = await callCtrl.testMicHardware();
      if (result.ok) {
        content.innerHTML = `
          <div class="test-success">
            <strong>✅ Microphone hardware is working properly!</strong>
            <ul style="margin:8px 0 0 18px;padding:0;font-size:0.92rem;">
              <li><strong>Device detected:</strong> ${escapeHtml(result.deviceLabel)} (${result.devicesCount} audio input(s))</li>
              <li><strong>Speech Recognition Engine:</strong> ${escapeHtml(result.speechEngine)}</li>
              <li><strong>Audio Level Peak:</strong> ${result.maxLevel > 0 ? `${result.maxLevel}% (sound detected successfully!)` : '0% (no loud sound heard during 2s check — check physical mic switch)'}</li>
            </ul>
            <div class="small-note" style="margin-top:6px;">Your microphone is ready. Tap <strong>Start demo call</strong> and speak short entries like <em>"Sold two teas for ₹30"</em>.</div>
          </div>
        `;
      } else {
        content.innerHTML = `
          <div class="test-failure">
            <strong>❌ ${escapeHtml(result.title)}</strong>
            <div style="margin:4px 0;">${escapeHtml(result.details)}</div>
            <div style="margin-top:8px;font-size:0.9rem;">
              <strong>Troubleshooting steps:</strong>
              <ol style="margin:4px 0 0 18px;padding:0;">
                <li>Click the <strong>lock / site settings icon</strong> at the left of your browser address bar.</li>
                <li>Ensure <strong>Microphone</strong> permission is set to <strong>Allow</strong>.</li>
                <li>Check Windows/Mac Settings &gt; Privacy &gt; Microphone to ensure browser access is turned on.</li>
                <li>If your browser lacks SpeechRecognition (e.g. Firefox), you can use the typed phrase box or phone keypad anytime.</li>
              </ol>
            </div>
          </div>
        `;
      }
    } catch (err) {
      content.innerHTML = `<div class="test-failure">Error testing mic: ${escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('close-mic-test-btn')?.addEventListener('click', () => {
    document.getElementById('mic-test-panel')?.classList.add('hidden');
  });

  document.getElementById('autolisten-checkbox')?.addEventListener('change', (e) => {
    callCtrl.autoListen = e.target.checked;
    showBanner(`Auto-listen after speech is now ${callCtrl.autoListen ? 'enabled' : 'disabled'}.`);
  });

  document.getElementById('toggle-speaker-btn').addEventListener('click', (e) => {
    callCtrl.speakerEnabled = !callCtrl.speakerEnabled;
    e.target.textContent = callCtrl.speakerEnabled ? '🔊 Speaker On' : '🔇 Speaker Muted';
  });

  document.getElementById('toggle-slower-btn').addEventListener('click', () => {
    callCtrl.sendTurn({ dtmf: '#' });
  });

  document.getElementById('call-undo-btn').addEventListener('click', () => {
    callCtrl.sendTurn({ text: 'undo last entry' });
  });

  document.getElementById('call-repeat-btn').addEventListener('click', () => {
    callCtrl.sendTurn({ dtmf: '*' });
  });

  document.getElementById('text-utterance-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('text-utterance-input');
    const val = input.value.trim();
    if (!val) return;
    input.value = '';
    await callCtrl.sendTurn({ text: val });
  });

  document.getElementById('sample-phrase-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    const phrase = btn.dataset.phrase;
    const conf = btn.dataset.confidence ? Number(btn.dataset.confidence) : 1;
    callCtrl.sendTurn({ text: phrase, confidence: conf });
  });

  // DTMF Keypad: single click sends immediately when buffer is empty for menu keys,
  // OR builds multi-digit number when user prefers typing numbers; let's support instant single-key
  // for *, #, 8, 9 and smart buffer/immediate button!
  // Actually: if state expects numeric amount/quantity, append to buffer? Even simpler and intuitive:
  // Pressing a digit appends to buffer AND if user wants immediate single-digit menu action,
  // wait: in phone IVR, pressing `1` in Confirm or Language Select should act immediately without needing "Send #"!
  // And when entering a multi-digit amount (e.g. 50), we can inspect `session.missingField`!
  let lastSessionState = null;
  let lastMissingField = null;
  const origUpdate = callCtrl.callbacks.onSessionUpdate;
  callCtrl.callbacks.onSessionUpdate = (s) => {
    lastSessionState = s.state;
    lastMissingField = s.missingField;
    origUpdate(s);
  };

  document.getElementById('dtmf-keypad').addEventListener('click', (e) => {
    const btn = e.target.closest('.dtmf-btn');
    if (!btn) return;
    const key = btn.dataset.key;
    callCtrl.playDtmfTone(key);
    const bufferEl = document.getElementById('keypad-buffer');

    const numericEntryMode =
      lastSessionState === 'COLLECT_MISSING' &&
      ['amount', 'quantity', 'threshold'].includes(lastMissingField);

    if (numericEntryMode && /^\d$/.test(key)) {
      bufferEl.value += key;
      return;
    }

    if (bufferEl.value && /^\d$/.test(key)) {
      bufferEl.value += key;
      return;
    }

    callCtrl.sendTurn({ dtmf: key });
  });

  document.getElementById('keypad-send-btn').addEventListener('click', () => {
    const bufferEl = document.getElementById('keypad-buffer');
    const val = bufferEl.value.trim();
    if (!val) return;
    bufferEl.value = '';
    callCtrl.sendTurn({ dtmf: val });
  });

  document.getElementById('keypad-clear-btn').addEventListener('click', () => {
    document.getElementById('keypad-buffer').value = '';
  });

  // --- Ledger Forms ---
  document.getElementById('add-sale-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      item: fd.get('item'),
      quantity: Number(fd.get('quantity')),
      amount: Number(fd.get('amount')),
      paymentType: fd.get('paymentType'),
      unitCost: fd.get('unitCost') ? Number(fd.get('unitCost')) : null,
    };
    try {
      await api(`/api/sales?vendorId=${encodeURIComponent(state.vendorId)}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      e.target.reset();
      e.target.querySelector('[name="quantity"]').value = 1;
      showBanner('Sale recorded.');
      await refreshDashboard();
    } catch (err) {
      if (err.code === 'NEGATIVE_STOCK_CONFIRMATION_REQUIRED') {
        if (confirm(`${err.message}\n\nClick OK to confirm and allow negative stock.`)) {
          await api(`/api/sales?vendorId=${encodeURIComponent(state.vendorId)}`, {
            method: 'POST',
            body: JSON.stringify({ ...payload, allowNegativeStock: true }),
          });
          e.target.reset();
          showBanner('Sale recorded with negative stock confirmed.', 'warn');
          await refreshDashboard();
        }
        return;
      }
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('add-expense-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api(`/api/expenses?vendorId=${encodeURIComponent(state.vendorId)}`, {
        method: 'POST',
        body: JSON.stringify({
          item: fd.get('item'),
          amount: Number(fd.get('amount')),
          category: fd.get('category'),
        }),
      });
      e.target.reset();
      showBanner('Expense recorded.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('add-stock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api(`/api/stock?vendorId=${encodeURIComponent(state.vendorId)}`, {
        method: 'POST',
        body: JSON.stringify({
          itemName: fd.get('itemName'),
          quantity: Number(fd.get('quantity')),
          unit: fd.get('unit') || 'pcs',
          lowStockThreshold: Number(fd.get('lowStockThreshold') || 5),
          unitCost: fd.get('unitCost') ? Number(fd.get('unitCost')) : null,
        }),
      });
      e.target.reset();
      showBanner('Stock updated.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('add-udhaar-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api(`/api/udhaar?vendorId=${encodeURIComponent(state.vendorId)}`, {
        method: 'POST',
        body: JSON.stringify({
          nickname: fd.get('nickname'),
          txType: fd.get('txType'),
          amount: Number(fd.get('amount')),
          note: fd.get('note'),
        }),
      });
      e.target.reset();
      showBanner('Udhaar entry saved.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  const toggleUdhaarPrivacy = () => {
    state.hideUdhaarBalances = !state.hideUdhaarBalances;
    renderDashboard();
    renderUdhaar();
  };
  document.getElementById('udhaar-privacy-btn').addEventListener('click', toggleUdhaarPrivacy);
  document.getElementById('dash-udhaar-privacy-btn').addEventListener('click', toggleUdhaarPrivacy);

  document.getElementById('report-today-btn').addEventListener('click', () => {
    state.reportPeriod = 'today';
    loadReport();
  });
  document.getElementById('report-week-btn').addEventListener('click', () => {
    state.reportPeriod = 'week';
    loadReport();
  });

  document.getElementById('add-reminder-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const localDue = fd.get('dueAt');
    try {
      await api(`/api/reminders?vendorId=${encodeURIComponent(state.vendorId)}`, {
        method: 'POST',
        body: JSON.stringify({
          title: fd.get('title'),
          category: fd.get('category'),
          dueAt: new Date(localDue).toISOString(),
        }),
      });
      e.target.querySelector('[name="title"]').value = '';
      showBanner('Reminder saved.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  // --- Time Travel & Reminder Test Mode Controls ---
  document.getElementById('time-travel-1h-btn')?.addEventListener('click', () => {
    state.simulatedTimeOffsetMs += 3600 * 1000;
    renderReminders();
    showBanner(`Simulated clock advanced by 1 hour. Effective time: ${fmtDate(getEffectiveTime().toISOString())}`, 'warn');
  });

  document.getElementById('time-travel-1d-btn')?.addEventListener('click', () => {
    state.simulatedTimeOffsetMs += 24 * 3600 * 1000;
    renderReminders();
    showBanner(`Simulated clock advanced by 1 day. Effective time: ${fmtDate(getEffectiveTime().toISOString())}`, 'warn');
  });

  document.getElementById('reset-test-clock-btn')?.addEventListener('click', () => {
    state.simulatedTimeOffsetMs = 0;
    renderReminders();
    showBanner('Simulated clock reset to current real-time.');
  });

  document.getElementById('trigger-due-now-btn')?.addEventListener('click', () => {
    // Find the next upcoming reminder and advance clock to its due time
    const pending = (state.dashboard?.reminders || []).filter((r) => !r.completed);
    if (pending.length === 0) {
      showBanner('No pending reminders to trigger. Create one first.', 'warn');
      return;
    }
    const nextDue = pending.sort((a, b) => new Date(a.due_at) - new Date(b.due_at))[0];
    const diff = new Date(nextDue.due_at).getTime() - Date.now() + 1000;
    state.simulatedTimeOffsetMs = Math.max(diff, 0);
    renderReminders();
    showBanner(`Triggered: Clock set to due time of "${nextDue.title}". In-app alert displayed!`, 'warn');
  });

  document.getElementById('enable-browser-notif-btn')?.addEventListener('click', async () => {
    if (!('Notification' in window)) {
      showBanner('Browser notifications are not supported in this browser.', 'error');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      showBanner('Browser notifications enabled for due reminders.');
    } else {
      showBanner(`Browser notification permission was ${perm}. In-app alerts remain active.`, 'warn');
    }
  });

  document.getElementById('save-voice-settings-btn').addEventListener('click', async () => {
    const preferredLanguage = document.getElementById('settings-language-select').value;
    const slowerVoice = document.getElementById('settings-slower-checkbox').checked;
    try {
      await api(`/api/vendors/${encodeURIComponent(state.vendorId)}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage, slowerVoice }),
      });
      showBanner('Voice & language settings saved.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('reset-demo-btn').addEventListener('click', async () => {
    if (!confirm('Restore all demo shops, sales, expenses, stock, udhaar, and reminders to initial sample data?')) return;
    try {
      await api('/api/demo/reset', { method: 'POST' });
      showBanner('Demo ledger restored to sample data.');
      await refreshDashboard();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('run-tests-btn').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Running tests...';
    try {
      await api('/api/tests/run', { method: 'POST' });
      await loadTestResults();
      showBanner('Automated test suite completed.');
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      e.target.disabled = false;
      e.target.textContent = '▶ Run Automated Tests';
    }
  });

  loadInitial().catch((err) => showBanner(err.message, 'error'));
});

import {
  formatDailySummary,
  formatSCMMessage,
  formatSCMSubject,
  isValidSerial,
  normalizeTime,
  parseULDCodesFromText,
} from './scmFormatter.js';
import { StockStore } from './store.js';
import {
  CameraController,
  preprocessImageForOCR,
  recognizeULDsFromCanvas,
  renderSamplePlacardCanvas,
} from './scanner.js';

const store = new StockStore();

const uiState = {
  activeAirline: store.state.airlines.includes('VN') ? 'VN' : store.state.airlines[0] || 'VN',
  activeTab: 'keypad', // 'keypad' | 'serials' | 'scm'
  mobileView: 'list',  // 'list' | 'detail'
  keypadBuffer: '',
  searchQuery: '',
  highlightedSerial: null,
  detectedCandidates: [],
};

const el = (id) => document.getElementById(id);

const camera = new CameraController(el('cameraVideo'));
let cameraActive = false;
let toastTimer = null;
let audioCtx = null;

function playTone(kind = 'ok') {
  if (!store.state.settings.soundFeedback) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!audioCtx) audioCtx = new AudioContext();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = kind === 'ok' ? 880 : 220;
    osc.type = kind === 'ok' ? 'sine' : 'sawtooth';
    gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + (kind === 'ok' ? 0.08 : 0.2));
    osc.start();
    osc.stop(audioCtx.currentTime + (kind === 'ok' ? 0.09 : 0.21));
  } catch {
    // Ignore audio context restrictions
  }
}

function showToast(msg) {
  const toast = el('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2100);
}

async function copyToClipboard(text, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      showToast(label);
      return true;
    } catch {
      showToast('Copy failed — select text manually');
      return false;
    } finally {
      document.body.removeChild(area);
    }
  }
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', store.state.settings.theme || 'auto');
  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeChoice === (store.state.settings.theme || 'auto'));
  });
}

function setKeypadFeedback(text, kind = '') {
  const node = el('keypadFeedback');
  node.textContent = text;
  node.className = `status-feedback ${kind}`.trim();
}

function renderAll() {
  applyTheme();

  if (!store.state.airlines.includes(uiState.activeAirline)) {
    uiState.activeAirline = store.state.airlines[0] || 'VN';
  }

  const { settings } = store.state;
  el('topbarMeta').textContent = `${settings.station} · AKE · ${settings.time}`;
  el('workspace').dataset.mobileView = uiState.mobileView;

  renderAirlineList();
  renderDetailHeader();
  renderKeypad();
  renderSerialList();
  renderSCM();
  renderSettingsAirlines();
}

function renderAirlineList() {
  const summaries = store.getAllAirlineSummaries();
  const grandTotal = summaries.reduce((acc, s) => acc + s.effectiveCount, 0);
  const activeCount = summaries.filter((s) => s.effectiveCount > 0).length;

  el('grandTotal').textContent = String(grandTotal);
  el('activeAirlinesCount').textContent = `${activeCount} / ${summaries.length}`;
  el('sampleBanner').hidden = grandTotal > 0;

  const listEl = el('airlineList');
  listEl.innerHTML = '';

  for (const item of summaries) {
    const row = document.createElement('div');
    row.className = `airline-row${item.code === uiState.activeAirline ? ' active' : ''}`;
    row.setAttribute('role', 'listitem');

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'airline-main';
    mainBtn.addEventListener('click', () => {
      uiState.activeAirline = item.code;
      uiState.mobileView = 'detail';
      uiState.keypadBuffer = '';
      uiState.highlightedSerial = null;
      renderAll();
    });

    const countSpan = document.createElement('span');
    countSpan.className = `airline-count mono${item.effectiveCount === 0 ? ' zero' : ''}`;
    countSpan.textContent = String(item.effectiveCount);

    const infoDiv = document.createElement('div');
    infoDiv.className = 'airline-info';

    const codeSpan = document.createElement('span');
    codeSpan.className = 'airline-code mono';
    codeSpan.textContent = item.code;

    const subDiv = document.createElement('div');
    subDiv.className = 'airline-sub';
    if (item.serialCount > 0 && item.mismatch) {
      const diff = item.manualTally - item.serialCount;
      const badge = document.createElement('span');
      badge.className = 'badge-warn mono';
      badge.textContent =
        diff > 0
          ? `${item.serialCount}/${item.manualTally} serials · ${diff} left`
          : `${item.serialCount} serials vs ${item.manualTally} tally`;
      subDiv.appendChild(badge);
    } else if (item.serialCount > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge-ok mono';
      badge.textContent = `${item.serialCount} AKE · SCM ready`;
      subDiv.appendChild(badge);
    } else if (item.effectiveCount > 0) {
      subDiv.textContent = 'Count only · tap for SCM';
    } else {
      subDiv.textContent = 'Tap for keypad / SCM';
    }

    infoDiv.append(codeSpan, subDiv);
    mainBtn.append(countSpan, infoDiv);

    const controls = document.createElement('div');
    controls.className = 'row-controls';

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'row-scan-btn';
    scanBtn.title = `Scan ${item.code} AKE`;
    scanBtn.setAttribute('aria-label', `Camera scan ${item.code} AKE`);
    scanBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`;
    scanBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openScanModal(item.code);
    });

    const stepper = document.createElement('div');
    stepper.className = 'stepper';

    const minusBtn = document.createElement('button');
    minusBtn.type = 'button';
    minusBtn.setAttribute('aria-label', `Decrease ${item.code} tally`);
    minusBtn.textContent = '−';
    minusBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.adjustTally(item.code, -1);
    });

    const divBar = document.createElement('span');
    divBar.className = 'stepper-divider';

    const plusBtn = document.createElement('button');
    plusBtn.type = 'button';
    plusBtn.setAttribute('aria-label', `Increase ${item.code} tally`);
    plusBtn.textContent = '+';
    plusBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.adjustTally(item.code, 1);
    });

    stepper.append(minusBtn, divBar, plusBtn);
    controls.append(scanBtn, stepper);
    row.append(mainBtn, controls);
    listEl.appendChild(row);
  }
}

function renderDetailHeader() {
  const code = uiState.activeAirline;
  const ulds = store.getULDs(code);
  const manual = store.getManualTally(code);

  el('activeAirlineCode').textContent = code;
  el('activeAirlineMeta').textContent = `${ulds.length} AKE logged`;
  el('tabSerialCount').textContent = String(ulds.length);
  el('keypadAirlineSuffix').textContent = code;
  el('scanAirlineLabel').textContent = code;

  const reconcileBox = el('reconcileNotice');
  if (manual !== null && manual !== ulds.length) {
    reconcileBox.hidden = false;
    const diff = manual - ulds.length;
    el('reconcileText').textContent =
      diff > 0
        ? `Tally is ${manual}, ${ulds.length} serials logged (${diff} missing)`
        : `Tally is ${manual}, ${ulds.length} serials logged`;
  } else {
    reconcileBox.hidden = true;
  }

  // Toggle tab panels
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === uiState.activeTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  el('panelKeypad').hidden = uiState.activeTab !== 'keypad';
  el('panelSerials').hidden = uiState.activeTab !== 'serials';
  el('panelScm').hidden = uiState.activeTab !== 'scm';
}

function renderKeypad() {
  const code = uiState.activeAirline;
  const ulds = store.getULDs(code);
  const buf = uiState.keypadBuffer;
  const readout = el('serialReadout');
  const display = el('uldDisplay');

  if (!buf) {
    readout.innerHTML = '<span class="uld-serial-placeholder">00000</span>';
  } else {
    const remaining = Math.max(0, 5 - buf.length);
    readout.innerHTML = `${buf}<span class="uld-serial-placeholder">${'·'.repeat(remaining)}</span>`;
  }

  const valid = isValidSerial(buf);
  display.classList.toggle('ready', valid);
  display.classList.remove('error');

  const addBtn = el('btnAddSerial');
  addBtn.disabled = !valid;
  addBtn.textContent = valid ? `Add AKE${buf}${code}` : `Add AKE · ${code}`;

  el('btnUndoLast').disabled = ulds.length === 0;

  // Recent 5 ULDs strip
  const recentEl = el('recentChips');
  if (ulds.length === 0) {
    recentEl.hidden = true;
  } else {
    recentEl.hidden = false;
    recentEl.innerHTML = '';
    const recent = ulds.slice(-5).reverse();
    for (const item of recent) {
      const chip = document.createElement('span');
      chip.className = 'uld-chip mono';
      chip.innerHTML = `<span>AKE${item.serial}${item.airlineCode}</span>`;
      const del = document.createElement('button');
      del.type = 'button';
      del.setAttribute('aria-label', `Remove AKE${item.serial}${item.airlineCode}`);
      del.textContent = '×';
      del.addEventListener('click', () => {
        store.removeULD(code, item.id);
        showToast(`Removed AKE${item.serial}${item.airlineCode}`);
      });
      chip.appendChild(del);
      recentEl.appendChild(chip);
    }
  }
}

function commitKeypadSerial() {
  const code = uiState.activeAirline;
  const serial = uiState.keypadBuffer;
  const res = store.addULD(code, serial, 'keypad');
  if (!res.ok) {
    el('uldDisplay').classList.add('error');
    setKeypadFeedback(res.message, res.reason === 'duplicate' ? 'warn' : 'err');
    playTone('err');
    if (res.reason === 'duplicate') {
      uiState.highlightedSerial = serial;
      uiState.keypadBuffer = '';
      setTimeout(() => renderKeypad(), 450);
    }
    return;
  }

  uiState.keypadBuffer = '';
  uiState.highlightedSerial = null;
  playTone('ok');
  const count = store.getULDs(code).length;
  setKeypadFeedback(`Logged AKE${res.record.serial}${code} (#${count})`, 'ok');
  renderAll();
}

function handleKeyInput(key) {
  if (key === 'CLR') {
    uiState.keypadBuffer = '';
    setKeypadFeedback(
      store.state.settings.autoAddFiveDigits
        ? 'Type 5-digit serial (auto-adds at 5)'
        : 'Type 4 or 5-digit serial, then tap Add'
    );
    renderKeypad();
    return;
  }

  if (key === 'DEL') {
    uiState.keypadBuffer = uiState.keypadBuffer.slice(0, -1);
    renderKeypad();
    return;
  }

  if (/^\d$/.test(key) && uiState.keypadBuffer.length < 5) {
    uiState.keypadBuffer += key;
    renderKeypad();
    if (uiState.keypadBuffer.length === 5 && store.state.settings.autoAddFiveDigits) {
      commitKeypadSerial();
    }
  }
}

function renderSerialList() {
  const code = uiState.activeAirline;
  const ulds = store.getULDs(code);
  const query = uiState.searchQuery.trim().toUpperCase();
  const container = el('serialListContainer');

  if (ulds.length === 0) {
    container.innerHTML = `<div class="empty-state">No AKE serials logged for <strong class="mono">${code}</strong> yet. Use the Keypad or Camera OCR to add units.</div>`;
    return;
  }

  const filtered = ulds
    .map((item, idx) => ({ item, index: idx + 1 }))
    .filter(({ item }) => {
      if (!query) return true;
      const full = `AKE${item.serial}${item.airlineCode}`;
      return full.includes(query) || item.serial.includes(query);
    });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">No serials match "${query}".</div>`;
    return;
  }

  const list = document.createElement('div');
  list.className = 'serial-list';

  for (const { item, index } of filtered) {
    const row = document.createElement('div');
    row.className = `serial-item${uiState.highlightedSerial === item.serial ? ' highlight' : ''}`;

    const left = document.createElement('div');
    left.className = 'serial-num';
    left.innerHTML = `
      <span class="serial-index mono">${index}</span>
      <span class="serial-code mono">AKE${item.serial}${item.airlineCode}</span>
      <span class="method-tag">${item.method}</span>
    `;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pill-btn';
    delBtn.style.color = 'var(--danger)';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      store.removeULD(code, item.id);
      showToast(`Removed AKE${item.serial}${item.airlineCode}`);
    });

    row.append(left, delBtn);
    list.appendChild(row);
  }

  container.innerHTML = '';
  container.appendChild(list);
}

function renderSCM() {
  const code = uiState.activeAirline;
  const ulds = store.getULDs(code);
  const { settings, correctionByAirline } = store.state;
  const isCorrection = Boolean(correctionByAirline[code]);

  el('inputStation').value = settings.station;
  el('inputDate').value = settings.date;
  el('inputTime').value = settings.time;
  el('toggleCorrection').checked = isCorrection;

  document.querySelectorAll('.time-presets [data-time]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.time === settings.time);
  });

  const subject = formatSCMSubject({
    airlineCode: code,
    date: settings.date,
    isCorrection,
  });

  const scm = formatSCMMessage({
    station: settings.station,
    date: settings.date,
    time: settings.time,
    airlineCode: code,
    ulds,
  });

  el('scmSubjectText').textContent = subject;
  el('scmOutputPre').textContent = scm.text;
  el('scmLineMeta').textContent = `${scm.lineCount} line${scm.lineCount === 1 ? '' : 's'} · ${scm.totalCount} AKE`;

  const badge = el('scmValidationBadge');
  if (scm.isEmpty) {
    badge.className = 'badge-warn';
    badge.textContent = 'No AKE serials logged';
  } else {
    badge.className = 'badge-ok';
    badge.textContent = 'IATA SCM Valid · 5/line · No signature';
  }
}

function renderSettingsAirlines() {
  el('settingsRecipient').value = store.state.settings.recipientEmail || '';
  el('toggleAutoAdd').checked = Boolean(store.state.settings.autoAddFiveDigits);
  el('toggleAutoAddScan').checked = Boolean(store.state.settings.autoAddSingleScanMatch);
  el('toggleAutoAddScanQuick').checked = Boolean(store.state.settings.autoAddSingleScanMatch);
  el('toggleSound').checked = Boolean(store.state.settings.soundFeedback);

  const grid = el('settingsAirlineTags');
  grid.innerHTML = '';
  for (const code of store.state.airlines) {
    const chip = document.createElement('span');
    chip.className = 'uld-chip mono';
    chip.innerHTML = `<span>${code}</span>`;
    if (store.state.airlines.length > 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Remove airline ${code}`);
      btn.textContent = '×';
      btn.addEventListener('click', () => {
        store.removeAirline(code);
        showToast(`Removed ${code}`);
      });
      chip.appendChild(btn);
    }
    grid.appendChild(chip);
  }
}

/* Camera & OCR Modal Logic */
function openScanModal(targetAirline) {
  if (typeof targetAirline === 'string' && targetAirline) {
    uiState.activeAirline = targetAirline;
    renderAll();
  }
  el('scanAirlineLabel').textContent = uiState.activeAirline;
  uiState.detectedCandidates = [];
  el('detectedContainer').hidden = true;
  el('ocrTextInput').value = '';
  el('scanStatus').textContent = '';
  el('cameraPreviewCanvas').hidden = true;
  el('cameraVideo').hidden = true;
  el('cameraPlaceholder').hidden = false;
  el('btnStartCamera').hidden = false;
  el('btnCaptureFrame').hidden = true;
  el('btnTorch').hidden = true;
  el('modalScan').hidden = false;
}

function closeScanModal() {
  camera.stop();
  cameraActive = false;
  el('modalScan').hidden = true;
}

function renderDetectedCandidates() {
  const container = el('detectedContainer');
  const listEl = el('detectedList');
  if (uiState.detectedCandidates.length === 0) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  listEl.innerHTML = '';

  uiState.detectedCandidates.forEach((cand, idx) => {
    const existing = store.getULDs(cand.airlineCode).some((u) => u.serial === cand.serial);
    const mismatchAirline = cand.airlineCode !== uiState.activeAirline;

    const row = document.createElement('label');
    row.className = 'detected-item';
    row.style.cursor = 'pointer';

    const left = document.createElement('div');
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '10px';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = cand.selected && !existing;
    cb.disabled = existing;
    cb.addEventListener('change', () => {
      uiState.detectedCandidates[idx].selected = cb.checked;
    });

    const textWrap = document.createElement('div');
    textWrap.innerHTML = `<div class="mono" style="font-weight:700;">AKE${cand.serial}${cand.airlineCode}</div>`;

    left.append(cb, textWrap);

    const right = document.createElement('div');
    if (existing) {
      right.innerHTML = '<span class="badge-warn">Duplicate</span>';
    } else if (mismatchAirline) {
      right.innerHTML = `<span class="badge-warn">Routes to ${cand.airlineCode}</span>`;
    } else {
      right.innerHTML = '<span class="badge-ok">Ready</span>';
    }

    row.append(left, right);
    listEl.appendChild(row);
  });
}

function applyParsedCandidates(candidates, statusMessage, { allowAutoAdd = false } = {}) {
  uiState.detectedCandidates = candidates.map((c) => ({ ...c, selected: true }));

  if (allowAutoAdd && store.state.settings.autoAddSingleScanMatch && candidates.length === 1) {
    const only = candidates[0];
    const isDuplicate = store.getULDs(only.airlineCode).some((u) => u.serial === only.serial);
    const sameAirline = only.airlineCode === uiState.activeAirline;

    if (!isDuplicate && sameAirline) {
      const res = store.addULD(only.airlineCode, only.serial, 'scan');
      if (res.ok) {
        playTone('ok');
        const total = store.getULDs(only.airlineCode).length;
        showToast(`Auto-added AKE${only.serial}${only.airlineCode} (#${total})`);
        closeScanModal();
        return;
      }
    }
  }

  el('scanStatus').textContent = statusMessage;
  renderDetectedCandidates();
}

async function runOcrOnImageSource(source, cropCenterBand) {
  el('scanStatus').textContent = 'Reading ULD text...';
  try {
    const processed = preprocessImageForOCR(source, { cropCenterBand });
    const preview = el('cameraPreviewCanvas');
    preview.width = processed.width;
    preview.height = processed.height;
    preview.getContext('2d').drawImage(processed, 0, 0);
    preview.hidden = false;
    el('cameraVideo').hidden = true;
    el('cameraPlaceholder').hidden = true;

    const { rawText, candidates } = await recognizeULDsFromCanvas(processed, uiState.activeAirline);
    if (rawText) {
      el('ocrTextInput').value = rawText;
    }
    if (candidates.length > 0) {
      applyParsedCandidates(candidates, `Found ${candidates.length} ULD code(s)`, { allowAutoAdd: true });
    } else {
      applyParsedCandidates([], 'No ULD matched — edit text below or retry closer');
    }
  } catch (err) {
    el('scanStatus').textContent = `${err.message} — use iOS Live Text box below`;
  }
}

/* Modals: Summary & History */
function openSummaryModal() {
  const text = formatDailySummary({
    station: store.state.settings.station,
    date: store.state.settings.date,
    time: store.state.settings.time,
    airlines: store.getAllAirlineSummaries(),
  });
  el('summaryPre').textContent = text;
  el('modalSummary').hidden = false;
}

function openHistoryModal() {
  const listEl = el('historyList');
  const { history } = store.state;
  if (history.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No saved SCMs yet. Open the SCM tab and tap <strong>Save to History</strong>.</div>';
  } else {
    listEl.innerHTML = '';
    for (const item of history) {
      const card = document.createElement('div');
      card.className = 'card';
      card.style.marginBottom = '10px';
      const ts = new Date(item.savedAt).toLocaleString();
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
          <strong class="mono">${item.subject}</strong>
          <span class="badge-ok mono">${item.totalCount} AKE</span>
        </div>
        <div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">Saved ${ts}</div>
        <pre class="scm-pre mono" style="max-height:130px; overflow-y:auto;">${item.body}</pre>
      `;
      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '8px';
      actions.style.marginTop = '8px';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'pill-btn active';
      copyBtn.textContent = 'Copy SCM';
      copyBtn.addEventListener('click', () => copyToClipboard(item.body, 'Copied saved SCM'));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pill-btn';
      delBtn.style.color = 'var(--danger)';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => {
        store.deleteHistoryItem(item.id);
        openHistoryModal();
      });

      actions.append(copyBtn, delBtn);
      card.appendChild(actions);
      listEl.appendChild(card);
    }
  }
  el('modalHistory').hidden = false;
}

/* Wire Up Events */
function bindEvents() {
  store.subscribe(renderAll);

  el('btnBack').addEventListener('click', () => {
    uiState.mobileView = 'list';
    renderAll();
  });

  el('btnLoadSample').addEventListener('click', () => {
    store.loadSampleVN();
    uiState.activeAirline = 'VN';
    uiState.activeTab = 'scm';
    uiState.mobileView = 'detail';
    renderAll();
    showToast('Loaded 30 VN AKE sample units');
  });

  el('btnSyncTally').addEventListener('click', () => {
    const code = uiState.activeAirline;
    const nextManual = { ...store.state.manualTallyByAirline };
    delete nextManual[code];
    store.state.manualTallyByAirline = nextManual;
    store.notify();
    showToast(`${code} count synced to logged serials`);
  });

  el('btnClearAirline').addEventListener('click', () => {
    const code = uiState.activeAirline;
    const count = store.getEffectiveCount(code);
    if (count === 0) return;
    if (window.confirm(`Clear all logged AKE units and tally for ${code}?`)) {
      store.clearAirline(code);
      uiState.keypadBuffer = '';
      showToast(`Cleared ${code}`);
    }
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.activeTab = btn.dataset.tab;
      renderAll();
    });
  });

  el('keypadGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-key]');
    if (!btn) return;
    handleKeyInput(btn.dataset.key);
  });

  el('btnAddSerial').addEventListener('click', commitKeypadSerial);

  el('btnUndoLast').addEventListener('click', () => {
    const removed = store.undoLastULD(uiState.activeAirline);
    if (removed) {
      setKeypadFeedback(`Removed AKE${removed.serial}${removed.airlineCode}`, 'warn');
      showToast(`Undid AKE${removed.serial}${removed.airlineCode}`);
    }
  });

  el('serialSearch').addEventListener('input', (e) => {
    uiState.searchQuery = e.target.value;
    renderSerialList();
  });

  // Desktop keyboard shortcuts when on keypad tab
  window.addEventListener('keydown', (e) => {
    const modalOpen = !el('modalScan').hidden || !el('modalSettings').hidden || !el('modalSummary').hidden || !el('modalHistory').hidden;
    if (modalOpen) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (uiState.activeTab !== 'keypad') return;

    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      handleKeyInput(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleKeyInput('DEL');
    } else if (e.key === 'Escape') {
      handleKeyInput('CLR');
    } else if (e.key === 'Enter' && isValidSerial(uiState.keypadBuffer)) {
      e.preventDefault();
      commitKeypadSerial();
    }
  });

  // SCM Controls
  el('inputStation').addEventListener('input', (e) => {
    store.updateSettings({ station: e.target.value });
  });
  el('inputDate').addEventListener('change', (e) => {
    store.updateSettings({ date: e.target.value });
  });
  el('inputTime').addEventListener('change', (e) => {
    store.updateSettings({ time: e.target.value });
  });

  document.querySelectorAll('.time-presets [data-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.time === 'NOW' ? normalizeTime('') : btn.dataset.time;
      store.updateSettings({ time: val });
    });
  });

  el('toggleCorrection').addEventListener('change', (e) => {
    store.setCorrection(uiState.activeAirline, e.target.checked);
  });

  el('btnCopySubject').addEventListener('click', () => {
    copyToClipboard(el('scmSubjectText').textContent, 'Copied email subject');
  });

  el('btnCopyScm').addEventListener('click', () => {
    copyToClipboard(el('scmOutputPre').textContent, 'Copied IATA SCM');
  });

  el('btnEmailScm').addEventListener('click', () => {
    const to = encodeURIComponent(store.state.settings.recipientEmail || '');
    const subject = encodeURIComponent(el('scmSubjectText').textContent);
    const body = encodeURIComponent(el('scmOutputPre').textContent);
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
  });

  el('btnShareScm').addEventListener('click', async () => {
    const title = el('scmSubjectText').textContent;
    const text = el('scmOutputPre').textContent;
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
      } catch {
        // User canceled share sheet
      }
    } else {
      copyToClipboard(`${title}\n\n${text}`, 'Copied Subject + SCM');
    }
  });

  el('btnSaveHistory').addEventListener('click', () => {
    const code = uiState.activeAirline;
    store.saveSnapshot({
      airlineCode: code,
      subject: el('scmSubjectText').textContent,
      body: el('scmOutputPre').textContent,
      totalCount: store.getULDs(code).length,
    });
    showToast(`Saved ${code} SCM to history`);
  });

  // Scanner modal triggers
  el('btnOpenScan').addEventListener('click', openScanModal);
  el('btnScanFromKeypad').addEventListener('click', openScanModal);

  el('btnStartCamera').addEventListener('click', async () => {
    el('scanStatus').textContent = 'Starting rear camera...';
    try {
      const hasTorch = await camera.start();
      cameraActive = true;
      el('cameraPlaceholder').hidden = true;
      el('cameraPreviewCanvas').hidden = true;
      el('cameraVideo').hidden = false;
      el('btnStartCamera').hidden = true;
      el('btnCaptureFrame').hidden = false;
      el('btnTorch').hidden = !hasTorch;
      el('scanStatus').textContent = 'Align AKE stencil inside frame';
    } catch (err) {
      el('scanStatus').textContent = `${err.message} — use Photo/Upload or iOS Live Text`;
    }
  });

  el('btnCaptureFrame').addEventListener('click', async () => {
    if (!cameraActive) return;
    await runOcrOnImageSource(el('cameraVideo'), true);
    camera.stop();
    cameraActive = false;
    el('btnStartCamera').hidden = false;
    el('btnCaptureFrame').hidden = true;
    el('btnTorch').hidden = true;
  });

  el('btnTorch').addEventListener('click', async () => {
    const on = await camera.toggleTorch();
    el('btnTorch').textContent = `Torch: ${on ? 'On' : 'Off'}`;
  });

  el('inputPhotoFile').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      runOcrOnImageSource(img, false);
    };
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  });

  el('btnTestPlacard').addEventListener('click', () => {
    camera.stop();
    cameraActive = false;
    const canvas = el('cameraPreviewCanvas');
    const sample = renderSamplePlacardCanvas(canvas, uiState.activeAirline);
    canvas.hidden = false;
    el('cameraVideo').hidden = true;
    el('cameraPlaceholder').hidden = true;
    el('btnStartCamera').hidden = false;
    el('btnCaptureFrame').hidden = true;
    el('ocrTextInput').value = sample.codeText;
    const candidates = parseULDCodesFromText(sample.codeText, uiState.activeAirline);
    applyParsedCandidates(candidates, `Simulated scan: ${sample.codeText}`, { allowAutoAdd: true });
  });

  el('btnParseText').addEventListener('click', () => {
    const raw = el('ocrTextInput').value;
    const candidates = parseULDCodesFromText(raw, uiState.activeAirline);
    applyParsedCandidates(
      candidates,
      candidates.length > 0 ? `Extracted ${candidates.length} ULD code(s)` : 'No valid AKE serials found',
      { allowAutoAdd: true }
    );
  });

  el('btnAddDetected').addEventListener('click', () => {
    let added = 0;
    for (const c of uiState.detectedCandidates) {
      if (!c.selected) continue;
      const res = store.addULD(c.airlineCode, c.serial, 'scan');
      if (res.ok) added++;
    }
    if (added > 0) {
      playTone('ok');
      showToast(`Added ${added} scanned AKE unit${added === 1 ? '' : 's'}`);
      closeScanModal();
    } else {
      showToast('No new ULDs selected');
    }
  });

  // Topbar Modals
  el('btnSummary').addEventListener('click', openSummaryModal);
  el('btnHistory').addEventListener('click', openHistoryModal);
  el('btnSettings').addEventListener('click', () => {
    renderSettingsAirlines();
    el('modalSettings').hidden = false;
  });

  el('btnCopySummary').addEventListener('click', () => {
    copyToClipboard(el('summaryPre').textContent, 'Copied daily summary');
  });

  el('btnClearShift').addEventListener('click', () => {
    if (window.confirm('Reset ALL airline counts and AKE serials for a new shift?')) {
      store.clearAllStock();
      el('modalSummary').hidden = true;
      showToast('Shift reset');
    }
  });

  // Settings
  el('settingsRecipient').addEventListener('change', (e) => {
    store.updateSettings({ recipientEmail: e.target.value.trim() });
  });
  el('toggleAutoAdd').addEventListener('change', (e) => {
    store.updateSettings({ autoAddFiveDigits: e.target.checked });
  });
  el('toggleAutoAddScan').addEventListener('change', (e) => {
    store.updateSettings({ autoAddSingleScanMatch: e.target.checked });
  });
  el('toggleAutoAddScanQuick').addEventListener('change', (e) => {
    store.updateSettings({ autoAddSingleScanMatch: e.target.checked });
  });
  el('toggleSound').addEventListener('change', (e) => {
    store.updateSettings({ soundFeedback: e.target.checked });
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.updateSettings({ theme: btn.dataset.themeChoice });
    });
  });

  el('btnAddAirline').addEventListener('click', () => {
    const input = el('inputNewAirline');
    const res = store.addAirline(input.value);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    input.value = '';
    showToast(`Added airline ${res.code}`);
  });

  // Close modal buttons + backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.closeModal;
      if (id === 'modalScan') closeScanModal();
      else el(id).hidden = true;
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target !== backdrop) return;
      if (backdrop.id === 'modalScan') closeScanModal();
      else backdrop.hidden = true;
    });
  });
}

// Register offline Service Worker for ramp PWA use
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

bindEvents();
renderAll();

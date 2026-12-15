import {
  formatDailySummary,
  formatDamagedList,
  formatDamagedSubject,
  formatDateParts,
  formatSCMMessage,
  formatSCMSubject,
  isValidSerial,
  normalizeTime,
} from './scmFormatter.js';
import { StockStore } from './store.js';

const store = new StockStore();

const uiState = {
  activeAirline: store.state.airlines.includes('VN') ? 'VN' : store.state.airlines[0] || 'VN',
  activeTab: 'scm', // 'scm' | 'serials' | 'keypad'
  mobileView: 'list',  // 'list' | 'detail'
  keypadBuffer: '',
  markDamaged: false,
  quickModalAirline: null,
  quickKeypadBuffer: '',
  quickMarkDamaged: false,
  justLoggedAirline: null,
  searchQuery: '',
  serialFilter: 'all', // 'all' | 'damaged'
  summaryTab: 'stock', // 'stock' | 'damaged'
  homeFilter: 'all',   // 'all' | 'scm' | 'active'
  highlightedSerial: null,
};

const el = (id) => document.getElementById(id);

let toastTimer = null;
let quickDupResetTimer = null;
let justLoggedTimer = null;
let audioCtx = null;

function triggerHaptic(pattern = 35, force = false) {
  if (!force && !store.state.settings.vibrationFeedback) return false;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration restrictions
  }
  return false;
}

function playTone(kind = 'ok') {
  if (!store.state.settings.soundFeedback) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (kind === 'plus' || kind === 'minus') {
      const startFreq = kind === 'plus' ? 1200 : 760;
      const endFreq = kind === 'plus' ? 620 : 390;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.028);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      osc.start(now);
      osc.stop(now + 0.032);
      return;
    }

    osc.frequency.value = kind === 'ok' ? 880 : 220;
    osc.type = kind === 'ok' ? 'sine' : 'sawtooth';
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'ok' ? 0.08 : 0.2));
    osc.start(now);
    osc.stop(now + (kind === 'ok' ? 0.09 : 0.21));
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

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast(`Exported ${filename}`);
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
  el('topbarMeta').textContent = `${settings.station} · AKE · ${settings.time}Z`;
  el('workspace').dataset.mobileView = uiState.mobileView;

  renderAirlineList();
  renderDetailHeader();
  renderKeypad();
  renderSerialList();
  renderSCM();
  renderSettingsAirlines();
}

function createAirlineRowElement(item) {
  const row = document.createElement('div');
  const rowClasses = ['airline-row'];
  if (item.code === uiState.activeAirline) rowClasses.push('active');
  if (item.scmRequired) rowClasses.push('scm-required');
  if (item.code === uiState.justLoggedAirline) rowClasses.push('just-logged');
  row.className = rowClasses.join(' ');
  row.setAttribute('role', 'listitem');

  const openDetail = () => {
    uiState.activeAirline = item.code;
    uiState.activeTab = 'scm';
    uiState.mobileView = 'detail';
    uiState.keypadBuffer = '';
    uiState.markDamaged = false;
    uiState.serialFilter = 'all';
    uiState.highlightedSerial = null;
    renderAll();
  };

  const mainArea = document.createElement('div');
  mainArea.className = 'airline-main';
  mainArea.setAttribute('role', 'button');
  mainArea.tabIndex = 0;
  mainArea.setAttribute('aria-label', `Open ${item.code} workspace`);
  mainArea.addEventListener('click', openDetail);
  mainArea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDetail();
    }
  });

  const countSpan = document.createElement('span');
  countSpan.className = `airline-count mono${item.effectiveCount === 0 ? ' zero' : ''}`;
  countSpan.textContent = String(item.effectiveCount);

  const infoDiv = document.createElement('div');
  infoDiv.className = 'airline-info';

  const codeRow = document.createElement('div');
  codeRow.className = 'airline-code-row';

  const codeSpan = document.createElement('span');
  codeSpan.className = 'airline-code mono';
  codeSpan.textContent = item.code;

  const scmBtn = document.createElement('button');
  scmBtn.type = 'button';
  scmBtn.className = `scm-toggle-pill mono${item.scmRequired ? ' active' : ''}`;
  scmBtn.setAttribute('aria-pressed', String(item.scmRequired));
  scmBtn.title = item.scmRequired
    ? `Unmark ${item.code} SCM required today`
    : `Mark ${item.code} as requiring SCM today`;
  scmBtn.textContent = item.scmRequired ? 'SCM ✓' : 'SCM';
  scmBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const enabled = store.toggleSCMRequired(item.code);
    playTone(enabled ? 'plus' : 'minus');
  });

  codeRow.append(codeSpan, scmBtn);

  const subDiv = document.createElement('div');
  subDiv.className = 'airline-sub';
  if (item.serialCount > 0 && item.mismatch) {
    const diff = item.manualTally - item.serialCount;
    const badge = document.createElement('span');
    badge.className = 'badge-warn mono';
    badge.textContent =
      diff > 0
        ? `${item.serialCount}/${item.manualTally} · ${diff} left`
        : `${item.serialCount} serials vs ${item.manualTally}`;
    subDiv.appendChild(badge);
  } else if (item.serialCount > 0) {
    const badge = document.createElement('span');
    badge.className = 'badge-ok mono';
    badge.textContent = 'SCM ready';
    subDiv.appendChild(badge);
  }

  if (item.damagedCount > 0) {
    const dmgBadge = document.createElement('span');
    dmgBadge.className = 'badge-danger mono';
    dmgBadge.textContent = `${item.damagedCount} DMG`;
    subDiv.appendChild(dmgBadge);
  }

  infoDiv.append(codeRow);
  if (subDiv.childNodes.length > 0) {
    infoDiv.append(subDiv);
  }
  mainArea.append(countSpan, infoDiv);

  const controls = document.createElement('div');
  controls.className = 'row-controls';

  if (item.scmRequired) {
    const quickBtn = document.createElement('button');
    quickBtn.type = 'button';
    quickBtn.className = 'quick-serial-btn mono';
    quickBtn.title = `Quick add ${item.code} AKE serial`;
    quickBtn.setAttribute('aria-label', `Quick add ${item.code} AKE serial`);
    quickBtn.textContent = '#';
    quickBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openQuickSerialModal(item.code);
    });

    const divider = document.createElement('span');
    divider.className = 'controls-divider';
    divider.setAttribute('aria-hidden', 'true');
    controls.append(quickBtn, divider);
  }

  const stepper = document.createElement('div');
  stepper.className = 'stepper';

  const minusBtn = document.createElement('button');
  minusBtn.type = 'button';
  minusBtn.setAttribute('aria-label', `Decrease ${item.code} tally`);
  minusBtn.textContent = '−';
  minusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(30);
    playTone('minus');
    store.adjustTally(item.code, -1);
  });

  const plusBtn = document.createElement('button');
  plusBtn.type = 'button';
  plusBtn.setAttribute('aria-label', `Increase ${item.code} tally`);
  plusBtn.textContent = '+';
  plusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(40);
    playTone('plus');
    store.adjustTally(item.code, 1);
  });

  stepper.append(minusBtn, plusBtn);
  controls.append(stepper);
  row.append(mainArea, controls);
  return row;
}

function renderAirlineList() {
  const summaries = store.getAllAirlineSummaries();
  const grandTotal = summaries.reduce((acc, s) => acc + s.effectiveCount, 0);
  const totalSerials = summaries.reduce((acc, s) => acc + s.serialCount, 0);
  const grandDamaged = summaries.reduce((acc, s) => acc + s.damagedCount, 0);
  const scmItems = summaries.filter((s) => s.scmRequired);
  const otherItems = summaries.filter((s) => !s.scmRequired);
  const activeItems = summaries.filter((s) => s.effectiveCount > 0 || s.serialCount > 0);
  const scmDueCount = scmItems.length;

  el('btnResetAllHome').disabled = grandTotal === 0 && totalSerials === 0 && scmDueCount === 0;
  el('btnClearScmHome').hidden = scmDueCount === 0;

  // Update filter chips
  el('filterCountAll').textContent = String(summaries.length);
  el('filterCountScm').textContent = String(scmDueCount);
  el('filterCountActive').textContent = String(activeItems.length);
  document.querySelectorAll('[data-home-filter]').forEach((btn) => {
    const active = btn.dataset.homeFilter === uiState.homeFilter;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  // Update sticky bottom bar Damaged pill
  el('bottomDamagedCount').textContent = String(grandDamaged);
  el('btnBottomDamaged').hidden = grandDamaged === 0;

  const listEl = el('airlineList');
  listEl.innerHTML = '';

  const renderGroup = (items, sectionTitle = '') => {
    if (sectionTitle) {
      const heading = document.createElement('div');
      heading.className = 'section-label';
      heading.textContent = sectionTitle;
      listEl.appendChild(heading);
    }
    const groupCard = document.createElement('div');
    groupCard.className = 'airline-list';
    for (const item of items) {
      groupCard.appendChild(createAirlineRowElement(item));
    }
    listEl.appendChild(groupCard);
  };

  if (uiState.homeFilter === 'scm') {
    el('listToolbarLabel').textContent = 'SCM Today';
    if (scmItems.length === 0) {
      listEl.innerHTML =
        '<div class="card empty-state">No airlines marked for SCM today.<br/>Switch to <strong>All</strong> and tap <strong>SCM</strong> on any airline to pin it here.</div>';
      return;
    }
    renderGroup(scmItems);
    return;
  }

  if (uiState.homeFilter === 'active') {
    el('listToolbarLabel').textContent = 'Active Airlines';
    if (activeItems.length === 0) {
      listEl.innerHTML =
        '<div class="card empty-state">No active counts or serials logged yet.</div>';
      return;
    }
    renderGroup(activeItems);
    return;
  }

  // 'all' view: pin SCM Today airlines at top when any are marked
  if (scmItems.length > 0) {
    el('listToolbarLabel').textContent = 'SCM Today';
    renderGroup(scmItems);
    if (otherItems.length > 0) {
      renderGroup(otherItems, 'Other Airlines');
    }
  } else {
    el('listToolbarLabel').textContent = 'Airlines';
    renderGroup(summaries);
  }
}

function renderDetailHeader() {
  const code = uiState.activeAirline;
  const ulds = store.getULDs(code);
  const damagedCount = store.getDamagedULDs(code).length;
  const manual = store.getManualTally(code);

  el('activeAirlineCode').textContent = code;
  el('activeAirlineMeta').textContent =
    damagedCount > 0
      ? `${ulds.length} AKE logged · ${damagedCount} DMG`
      : `${ulds.length} AKE logged`;
  el('tabSerialCount').textContent = String(ulds.length);
  el('keypadAirlineSuffix').textContent = code;

  const hasAirlineData =
    ulds.length > 0 ||
    store.getEffectiveCount(code) > 0 ||
    uiState.keypadBuffer.length > 0 ||
    uiState.markDamaged;
  el('btnClearAirline').disabled = !hasAirlineData;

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

  // Toggle workspace tab panels
  document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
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
  display.classList.toggle('ready', valid && !uiState.markDamaged);
  display.classList.toggle('damaged', uiState.markDamaged);
  display.classList.remove('error');

  el('toggleDamagedEntry').checked = uiState.markDamaged;
  el('damagedToggleBar').classList.toggle('active', uiState.markDamaged);
  el('damagedHint').textContent = store.state.settings.autoAddFiveDigits
    ? 'Tick before 5th digit (or tap DMG below)'
    : 'Applies when you tap Add AKE';

  const addBtn = el('btnAddSerial');
  addBtn.disabled = !valid;
  if (valid) {
    addBtn.textContent = uiState.markDamaged ? `Add AKE${buf}${code} (DMG)` : `Add AKE${buf}${code}`;
  } else {
    addBtn.textContent = uiState.markDamaged ? `Add Damaged AKE · ${code}` : `Add AKE · ${code}`;
  }

  el('btnUndoLast').disabled = ulds.length === 0;
  el('btnClearAirline').disabled = !(
    ulds.length > 0 ||
    store.getEffectiveCount(code) > 0 ||
    buf.length > 0 ||
    uiState.markDamaged
  );

  // Recent 5 ULDs strip (with quick DMG toggle + remove)
  const recentEl = el('recentChips');
  if (ulds.length === 0) {
    recentEl.hidden = true;
  } else {
    recentEl.hidden = false;
    recentEl.innerHTML = '';
    const recent = ulds.slice(-5).reverse();
    for (const item of recent) {
      const chip = document.createElement('span');
      chip.className = `uld-chip mono${item.damaged ? ' damaged' : ''}`;
      chip.innerHTML = `<span>AKE${item.serial}${item.airlineCode}</span>`;

      const dmgBtn = document.createElement('button');
      dmgBtn.type = 'button';
      dmgBtn.className = 'chip-dmg-btn mono';
      dmgBtn.title = item.damaged ? 'Clear damaged mark' : 'Mark as damaged';
      dmgBtn.setAttribute('aria-label', `${item.damaged ? 'Unmark' : 'Mark'} AKE${item.serial}${item.airlineCode} damaged`);
      dmgBtn.textContent = 'DMG';
      dmgBtn.addEventListener('click', () => {
        const updated = store.toggleULDDamaged(code, item.id);
        if (updated) {
          showToast(
            updated.damaged
              ? `Marked AKE${updated.serial}${updated.airlineCode} as damaged`
              : `Cleared damaged mark on AKE${updated.serial}${updated.airlineCode}`
          );
        }
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.setAttribute('aria-label', `Remove AKE${item.serial}${item.airlineCode}`);
      del.textContent = '×';
      del.addEventListener('click', () => {
        store.removeULD(code, item.id);
        showToast(`Removed AKE${item.serial}${item.airlineCode}`);
      });

      chip.append(dmgBtn, del);
      recentEl.appendChild(chip);
    }
  }
}

function commitKeypadSerial() {
  const code = uiState.activeAirline;
  const serial = uiState.keypadBuffer;
  const isDamaged = uiState.markDamaged;
  const res = store.addULD(code, serial, 'keypad', { damaged: isDamaged });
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
  uiState.markDamaged = false;
  uiState.highlightedSerial = null;
  playTone('ok');
  const count = store.getULDs(code).length;
  setKeypadFeedback(
    isDamaged
      ? `Logged AKE${res.record.serial}${code} as DAMAGED (#${count})`
      : `Logged AKE${res.record.serial}${code} (#${count})`,
    isDamaged ? 'warn' : 'ok'
  );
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
  const damagedCount = store.getDamagedULDs(code).length;
  const query = uiState.searchQuery.trim().toUpperCase();
  const container = el('serialListContainer');

  el('serialDamagedCount').textContent = String(damagedCount);
  document.querySelectorAll('[data-serial-filter]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.serialFilter === uiState.serialFilter);
  });

  if (ulds.length === 0) {
    container.innerHTML = `<div class="empty-state">No AKE serials logged for <strong class="mono">${code}</strong> yet. Use the Keypad to add units.</div>`;
    return;
  }

  const filtered = ulds
    .map((item, idx) => ({ item, index: idx + 1 }))
    .filter(({ item }) => {
      if (uiState.serialFilter === 'damaged' && !item.damaged) return false;
      if (!query) return true;
      const full = `AKE${item.serial}${item.airlineCode}`;
      return full.includes(query) || item.serial.includes(query);
    });

  if (filtered.length === 0) {
    container.innerHTML =
      uiState.serialFilter === 'damaged' && !query
        ? `<div class="empty-state">No damaged AKEs marked for <strong class="mono">${code}</strong>.</div>`
        : `<div class="empty-state">No serials match "${query}".</div>`;
    return;
  }

  const list = document.createElement('div');
  list.className = 'serial-list';

  for (const { item, index } of filtered) {
    const row = document.createElement('div');
    const classes = ['serial-item'];
    if (item.damaged) classes.push('damaged');
    if (uiState.highlightedSerial === item.serial) classes.push('highlight');
    row.className = classes.join(' ');

    const left = document.createElement('div');
    left.className = 'serial-num';
    left.innerHTML = `
      <span class="serial-index mono">${index}</span>
      <span class="serial-code mono">AKE${item.serial}${item.airlineCode}</span>
      ${item.damaged ? '<span class="badge-danger mono">DMG</span>' : `<span class="method-tag">${item.method}</span>`}
    `;

    const actions = document.createElement('div');
    actions.className = 'serial-actions';

    const dmgBtn = document.createElement('button');
    dmgBtn.type = 'button';
    dmgBtn.className = `pill-btn${item.damaged ? ' dmg-active' : ''}`;
    dmgBtn.textContent = item.damaged ? 'Damaged' : 'Mark DMG';
    dmgBtn.addEventListener('click', () => {
      const updated = store.toggleULDDamaged(code, item.id);
      if (updated) {
        showToast(
          updated.damaged
            ? `Marked AKE${updated.serial}${updated.airlineCode} as damaged`
            : `Cleared damaged mark on AKE${updated.serial}${updated.airlineCode}`
        );
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pill-btn';
    delBtn.style.color = 'var(--danger)';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => {
      store.removeULD(code, item.id);
      showToast(`Removed AKE${item.serial}${item.airlineCode}`);
    });

    actions.append(dmgBtn, delBtn);
    row.append(left, actions);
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
    badge.textContent = 'AHM 423 · .NIL (no AKE serials)';
  } else {
    badge.className = 'badge-ok';
    badge.textContent =
      scm.damagedCount > 0
        ? `IATA AHM 423 Valid · 5/line · SI ${scm.damagedCount} DMG`
        : 'IATA AHM 423 Valid · 5/line · UTC';
  }
}

function renderSettingsAirlines() {
  el('settingsRecipient').value = store.state.settings.recipientEmail || '';
  el('toggleAutoAdd').checked = Boolean(store.state.settings.autoAddFiveDigits);
  el('toggleSound').checked = Boolean(store.state.settings.soundFeedback);
  el('toggleVibrate').checked = store.state.settings.vibrationFeedback !== false;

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

/* Modals: Summary & History */
function renderSummaryModalContent() {
  const { station, date, time } = store.state.settings;
  const text = formatDailySummary({
    station,
    date,
    time,
    airlines: store.getAllAirlineSummaries(),
  });
  const allDamaged = store.getAllDamagedULDs();
  const damagedReport = formatDamagedList({
    station,
    date,
    time,
    ulds: allDamaged,
  });

  el('summaryPre').textContent = text;
  el('summaryDamagedPre').textContent = damagedReport.text;
  el('summaryDamagedCount').textContent = String(damagedReport.totalCount);

  const summaryTimeInput = el('summaryInputTime');
  if (summaryTimeInput && document.activeElement !== summaryTimeInput) {
    summaryTimeInput.value = time;
  }
  document.querySelectorAll('[data-summary-time]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.summaryTime === time);
  });

  document.querySelectorAll('.summary-tab-btn[data-summary-tab]').forEach((btn) => {
    const active = btn.dataset.summaryTab === uiState.summaryTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  el('summaryPanelStock').hidden = uiState.summaryTab !== 'stock';
  el('summaryPanelDamaged').hidden = uiState.summaryTab !== 'damaged';
}

function openSummaryModal(initialTab = 'stock') {
  uiState.summaryTab = initialTab;
  renderSummaryModalContent();
  el('modalSummary').hidden = false;
}

let pendingConfirmAction = null;

function openConfirmModal({ title = 'Confirm', message, confirmLabel = 'Confirm', onConfirm }) {
  el('confirmTitle').textContent = title;
  el('confirmMessage').textContent = message;
  el('btnConfirmOk').textContent = confirmLabel;
  pendingConfirmAction = onConfirm;
  el('modalConfirm').hidden = false;
}

function closeConfirmModal() {
  pendingConfirmAction = null;
  el('modalConfirm').hidden = true;
}

/* Modal: Quick Serial Entry from Home Screen */
function setQuickSerialFeedback(text, kind = '') {
  const node = el('quickSerialFeedback');
  node.textContent = text;
  node.className = `status-feedback ${kind}`.trim();
}

function getQuickSerialDefaultHint() {
  return store.state.settings.autoAddFiveDigits
    ? 'Type 5-digit serial (auto-saves & closes)'
    : 'Type 4 or 5-digit serial, then tap Add';
}

function renderQuickSerialModal() {
  const code = uiState.quickModalAirline;
  if (!code) return;

  const ulds = store.getULDs(code);
  const damagedCount = store.getDamagedULDs(code).length;
  const buf = uiState.quickKeypadBuffer;
  const readout = el('quickSerialReadout');
  const display = el('quickUldDisplay');

  el('quickSerialAirlineBadge').textContent = code;
  el('quickSerialAirlineSuffix').textContent = code;
  el('quickSerialCountMeta').textContent =
    damagedCount > 0 ? `${ulds.length} AKE · ${damagedCount} DMG` : `${ulds.length} AKE`;

  if (!buf) {
    readout.innerHTML = '<span class="uld-serial-placeholder">00000</span>';
  } else {
    const remaining = Math.max(0, 5 - buf.length);
    readout.innerHTML = `${buf}<span class="uld-serial-placeholder">${'·'.repeat(remaining)}</span>`;
  }

  const valid = isValidSerial(buf);
  display.classList.toggle('ready', valid && !uiState.quickMarkDamaged);
  display.classList.toggle('damaged', uiState.quickMarkDamaged);
  display.classList.remove('error');

  el('quickToggleDamaged').checked = uiState.quickMarkDamaged;
  el('quickDamagedToggleBar').classList.toggle('active', uiState.quickMarkDamaged);
  el('quickDamagedHint').textContent = store.state.settings.autoAddFiveDigits
    ? 'Tick before 5th digit'
    : 'Applies when you tap Add AKE';

  const addBtn = el('btnQuickAddSerial');
  addBtn.disabled = !valid;
  if (valid) {
    addBtn.textContent = uiState.quickMarkDamaged
      ? `Add AKE${buf}${code} (DMG)`
      : `Add AKE${buf}${code}`;
  } else {
    addBtn.textContent = uiState.quickMarkDamaged
      ? `Add Damaged AKE · ${code}`
      : `Add AKE · ${code}`;
  }
}

function openQuickSerialModal(airlineCode) {
  clearTimeout(quickDupResetTimer);
  uiState.quickModalAirline = airlineCode;
  uiState.quickKeypadBuffer = '';
  uiState.quickMarkDamaged = false;
  setQuickSerialFeedback(getQuickSerialDefaultHint());
  renderQuickSerialModal();
  el('modalQuickSerial').hidden = false;
}

function closeQuickSerialModal() {
  clearTimeout(quickDupResetTimer);
  uiState.quickModalAirline = null;
  uiState.quickKeypadBuffer = '';
  uiState.quickMarkDamaged = false;
  el('modalQuickSerial').hidden = true;
}

function commitQuickSerial() {
  const code = uiState.quickModalAirline;
  if (!code) return;
  const serial = uiState.quickKeypadBuffer;
  const isDamaged = uiState.quickMarkDamaged;
  const res = store.addULD(code, serial, 'keypad', { damaged: isDamaged });

  if (!res.ok) {
    el('quickUldDisplay').classList.add('error');
    setQuickSerialFeedback(res.message, res.reason === 'duplicate' ? 'warn' : 'err');
    playTone('err');
    if (res.reason === 'duplicate') {
      uiState.highlightedSerial = serial;
      uiState.quickKeypadBuffer = '';
      clearTimeout(quickDupResetTimer);
      quickDupResetTimer = setTimeout(() => {
        if (!el('modalQuickSerial').hidden) {
          renderQuickSerialModal();
        }
      }, 450);
    }
    return;
  }

  uiState.highlightedSerial = null;
  uiState.justLoggedAirline = code;
  clearTimeout(justLoggedTimer);
  justLoggedTimer = setTimeout(() => {
    uiState.justLoggedAirline = null;
  }, 1000);

  playTone('ok');
  closeQuickSerialModal();
  renderAirlineList();

  const count = store.getULDs(code).length;
  showToast(
    isDamaged
      ? `Logged AKE${res.record.serial}${code} as DAMAGED (#${count})`
      : `Logged AKE${res.record.serial}${code} (#${count})`
  );
}

function handleQuickKeyInput(key) {
  clearTimeout(quickDupResetTimer);

  if (key === 'CLR') {
    uiState.quickKeypadBuffer = '';
    setQuickSerialFeedback(getQuickSerialDefaultHint());
    renderQuickSerialModal();
    return;
  }

  if (key === 'DEL') {
    uiState.quickKeypadBuffer = uiState.quickKeypadBuffer.slice(0, -1);
    renderQuickSerialModal();
    return;
  }

  if (/^\d$/.test(key) && uiState.quickKeypadBuffer.length < 5) {
    uiState.quickKeypadBuffer += key;
    renderQuickSerialModal();
    if (uiState.quickKeypadBuffer.length === 5 && store.state.settings.autoAddFiveDigits) {
      commitQuickSerial();
    }
  }
}

/* Wire Up Events */
function bindEvents() {
  store.subscribe(() => {
    renderAll();
    if (!el('modalSummary').hidden) {
      renderSummaryModalContent();
    }
    if (!el('modalQuickSerial').hidden && uiState.quickModalAirline) {
      renderQuickSerialModal();
    }
  });

  el('btnBack').addEventListener('click', () => {
    uiState.mobileView = 'list';
    renderAll();
  });

  document.querySelectorAll('[data-home-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.homeFilter = btn.dataset.homeFilter;
      renderAirlineList();
    });
  });

  el('btnBottomDamaged').addEventListener('click', () => openSummaryModal('damaged'));

  el('btnClearScmHome').addEventListener('click', () => {
    store.clearAllSCMRequired();
    showToast('Cleared today’s SCM highlights');
  });

  el('btnResetAllHome').addEventListener('click', () => {
    openConfirmModal({
      title: 'Reset All Counts & Serials',
      message: 'Reset ALL airline counts and AKE serials to zero?',
      confirmLabel: 'Reset All',
      onConfirm: () => {
        store.clearAllStock();
        uiState.keypadBuffer = '';
        uiState.markDamaged = false;
        uiState.highlightedSerial = null;
        showToast('All counts and serials reset to zero');
      },
    });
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
    const hasSaved = store.getEffectiveCount(code) > 0 || store.getULDs(code).length > 0;
    if (!hasSaved) {
      if (uiState.keypadBuffer.length > 0 || uiState.markDamaged) {
        uiState.keypadBuffer = '';
        uiState.markDamaged = false;
        renderKeypad();
        showToast('Cleared keypad');
      }
      return;
    }
    openConfirmModal({
      title: `Clear ${code}`,
      message: `Clear all logged AKE units and tally for ${code}?`,
      confirmLabel: `Clear ${code}`,
      onConfirm: () => {
        store.clearAirline(code);
        uiState.keypadBuffer = '';
        uiState.markDamaged = false;
        uiState.highlightedSerial = null;
        showToast(`Cleared ${code}`);
      },
    });
  });

  document.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.activeTab = btn.dataset.tab;
      renderAll();
    });
  });

  el('toggleDamagedEntry').addEventListener('change', (e) => {
    uiState.markDamaged = e.target.checked;
    renderKeypad();
  });

  el('keypadGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-key]');
    if (!btn) return;
    handleKeyInput(btn.dataset.key);
  });

  el('btnAddSerial').addEventListener('click', commitKeypadSerial);

  // Quick Serial Modal events
  el('quickToggleDamaged').addEventListener('change', (e) => {
    uiState.quickMarkDamaged = e.target.checked;
    renderQuickSerialModal();
  });

  el('quickKeypadGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-key]');
    if (!btn) return;
    handleQuickKeyInput(btn.dataset.quickKey);
  });

  el('btnQuickAddSerial').addEventListener('click', commitQuickSerial);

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

  document.querySelectorAll('[data-serial-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.serialFilter = btn.dataset.serialFilter;
      renderSerialList();
    });
  });

  // Desktop keyboard shortcuts for Quick Serial modal & main keypad tab
  window.addEventListener('keydown', (e) => {
    if (!el('modalQuickSerial').hidden && el('modalConfirm').hidden) {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleQuickKeyInput(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleQuickKeyInput('DEL');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeQuickSerialModal();
      } else if (e.key === 'Enter' && isValidSerial(uiState.quickKeypadBuffer)) {
        e.preventDefault();
        commitQuickSerial();
      }
      return;
    }

    const modalOpen =
      !el('modalConfirm').hidden ||
      !el('modalSettings').hidden ||
      !el('modalSummary').hidden ||
      !el('modalQuickSerial').hidden;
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
      if (btn.dataset.time === 'NOW') {
        const now = new Date();
        store.updateSettings({
          date: formatDateParts(now).isoDate,
          time: normalizeTime(''),
        });
      } else {
        store.updateSettings({ time: btn.dataset.time });
      }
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

  // Topbar Modals
  el('btnSummary').addEventListener('click', () => openSummaryModal('stock'));
  el('btnSettings').addEventListener('click', () => {
    renderSettingsAirlines();
    el('modalSettings').hidden = false;
  });

  document.querySelectorAll('.summary-tab-btn[data-summary-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiState.summaryTab = btn.dataset.summaryTab;
      renderSummaryModalContent();
    });
  });

  el('summaryInputTime').addEventListener('change', (e) => {
    store.updateSettings({ time: e.target.value });
  });

  document.querySelectorAll('[data-summary-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.summaryTime === 'NOW') {
        const now = new Date();
        store.updateSettings({
          date: formatDateParts(now).isoDate,
          time: normalizeTime(''),
        });
      } else {
        store.updateSettings({ time: btn.dataset.summaryTime });
      }
    });
  });

  el('btnCopySummary').addEventListener('click', () => {
    copyToClipboard(el('summaryPre').textContent, 'Copied daily summary');
  });

  el('btnEmailSummary').addEventListener('click', () => {
    const { station, date, recipientEmail } = store.state.settings;
    const { subjectDate } = formatDateParts(date);
    const subject = `${station} ULD STOCK SUMMARY ${subjectDate}`;
    const to = encodeURIComponent(recipientEmail || '');
    const body = encodeURIComponent(el('summaryPre').textContent);
    window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${body}`;
  });

  el('btnShareSummary').addEventListener('click', async () => {
    const { station, date } = store.state.settings;
    const { subjectDate } = formatDateParts(date);
    const title = `${station} ULD STOCK SUMMARY ${subjectDate}`;
    const text = el('summaryPre').textContent;
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
      } catch {
        // User canceled share sheet
      }
    } else {
      copyToClipboard(`${title}\n\n${text}`, 'Copied daily summary');
    }
  });

  el('btnDownloadSummary').addEventListener('click', () => {
    const { station, date } = store.state.settings;
    const filename = `${station}-uld-summary-${date}.txt`;
    downloadTextFile(filename, el('summaryPre').textContent);
  });

  el('btnCopySummaryDamaged').addEventListener('click', () => {
    copyToClipboard(el('summaryDamagedPre').textContent, 'Copied all damaged AKEs');
  });

  el('btnEmailSummaryDamaged').addEventListener('click', () => {
    const { station, date, recipientEmail } = store.state.settings;
    const subject = formatDamagedSubject({ station, date });
    const to = encodeURIComponent(recipientEmail || '');
    const body = encodeURIComponent(el('summaryDamagedPre').textContent);
    window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${body}`;
  });

  el('btnShareSummaryDamaged').addEventListener('click', async () => {
    const { station, date } = store.state.settings;
    const title = formatDamagedSubject({ station, date });
    const text = el('summaryDamagedPre').textContent;
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
      } catch {
        // User canceled share sheet
      }
    } else {
      copyToClipboard(`${title}\n\n${text}`, 'Copied damaged AKE list');
    }
  });

  el('btnDownloadSummaryDamaged').addEventListener('click', () => {
    const { station, date } = store.state.settings;
    const filename = `${station}-damaged-ake-${date}.txt`;
    downloadTextFile(filename, el('summaryDamagedPre').textContent);
  });

  el('btnClearShift').addEventListener('click', () => {
    openConfirmModal({
      title: 'Reset Shift',
      message: 'Reset ALL airline counts and AKE serials for a new shift?',
      confirmLabel: 'Reset Shift',
      onConfirm: () => {
        store.clearAllStock();
        uiState.keypadBuffer = '';
        uiState.markDamaged = false;
        uiState.highlightedSerial = null;
        el('modalSummary').hidden = true;
        showToast('Shift reset');
      },
    });
  });

  // Confirmation modal actions
  el('btnConfirmCancel').addEventListener('click', closeConfirmModal);
  el('btnConfirmOk').addEventListener('click', () => {
    const action = pendingConfirmAction;
    closeConfirmModal();
    if (action) action();
  });

  // Settings
  el('settingsRecipient').addEventListener('change', (e) => {
    store.updateSettings({ recipientEmail: e.target.value.trim() });
  });
  el('toggleAutoAdd').addEventListener('change', (e) => {
    store.updateSettings({ autoAddFiveDigits: e.target.checked });
  });
  el('toggleSound').addEventListener('change', (e) => {
    store.updateSettings({ soundFeedback: e.target.checked, soundFeedbackSet: true });
    if (e.target.checked) playTone('plus');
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
      if (id === 'modalConfirm') closeConfirmModal();
      else if (id === 'modalQuickSerial') closeQuickSerialModal();
      else el(id).hidden = true;
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target !== backdrop) return;
      if (backdrop.id === 'modalConfirm') closeConfirmModal();
      else if (backdrop.id === 'modalQuickSerial') closeQuickSerialModal();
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

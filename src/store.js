/**
 * Local-first reactive store for ULD stock checks.
 * Schema mirrors a SwiftUI @Observable + SwiftData model for clean native iOS migration.
 */

import {
  DEFAULT_ULD_TYPE,
  formatDateParts,
  isValidAirlineCode,
  isValidSerial,
  normalizeAirlineCode,
  normalizeSerial,
  normalizeStationCode,
  normalizeTime,
} from './scmFormatter.js';

const STORAGE_KEY = 'uld_scm_stock_state_v1';

export const DEFAULT_AIRLINES = [
  'AH', 'AT', 'BI', 'HY', 'J2', 'KU', 'LY', 'MH', 'R7', 'VN', 'WB', 'WY',
];

const DEFAULT_AIRLINES_VERSION = 2;

function createDefaultState() {
  const { isoDate } = formatDateParts(new Date());
  return {
    airlines: [...DEFAULT_AIRLINES],
    defaultAirlinesVersion: DEFAULT_AIRLINES_VERSION,
    // Map of airlineCode -> Array<{ id, serial, uldType, airlineCode, addedAt, method }>
    uldsByAirline: {},
    // Optional physical headcount tally per airline (null when synced strictly to serial count)
    manualTallyByAirline: {},
    settings: {
      station: 'LHR',
      date: isoDate,
      time: '0600',
      recipientEmail: '',
      autoAddFiveDigits: true,
      soundFeedback: true,
      soundFeedbackSet: false,
      vibrationFeedback: true,
      theme: 'auto', // 'auto' | 'light' | 'dark'
    },
    correctionByAirline: {},
    scmRequiredByAirline: {},
    history: [], // Array<{ id, savedAt, airlineCode, subject, body, totalCount }>
  };
}

export class StockStore {
  constructor() {
    this.listeners = new Set();
    this.state = this.load();
  }

  load() {
    const fallback = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const mergedSettings = { ...fallback.settings, ...(parsed.settings || {}) };
      if (!parsed.settings?.soundFeedbackSet) {
        mergedSettings.soundFeedback = true;
      }
      let airlines = Array.isArray(parsed.airlines) && parsed.airlines.length > 0
        ? [...parsed.airlines]
        : [...fallback.airlines];
      if ((parsed.defaultAirlinesVersion || 1) < DEFAULT_AIRLINES_VERSION) {
        for (const added of ['WB', 'WY']) {
          if (!airlines.includes(added)) airlines.push(added);
        }
        airlines.sort();
      }
      return {
        ...fallback,
        ...parsed,
        defaultAirlinesVersion: DEFAULT_AIRLINES_VERSION,
        settings: mergedSettings,
        airlines,
        uldsByAirline: parsed.uldsByAirline || {},
        manualTallyByAirline: parsed.manualTallyByAirline || {},
        correctionByAirline: parsed.correctionByAirline || {},
        scmRequiredByAirline: parsed.scmRequiredByAirline || {},
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch {
      return fallback;
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors in restricted frames
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    this.save();
    for (const fn of this.listeners) fn(this.state);
  }

  getULDs(airlineCode) {
    return this.state.uldsByAirline[airlineCode] || [];
  }

  getManualTally(airlineCode) {
    const val = this.state.manualTallyByAirline[airlineCode];
    return typeof val === 'number' ? val : null;
  }

  getEffectiveCount(airlineCode) {
    const serialCount = this.getULDs(airlineCode).length;
    const manual = this.getManualTally(airlineCode);
    return manual !== null ? manual : serialCount;
  }

  getAllAirlineSummaries() {
    return this.state.airlines.map((code) => {
      const ulds = this.getULDs(code);
      const manualTally = this.getManualTally(code);
      const serialCount = ulds.length;
      const damagedCount = ulds.filter((u) => Boolean(u.damaged)).length;
      const effectiveCount = manualTally !== null ? manualTally : serialCount;
      return {
        code,
        serialCount,
        damagedCount,
        manualTally,
        effectiveCount,
        mismatch: manualTally !== null && manualTally !== serialCount,
        scmRequired: Boolean(this.state.scmRequiredByAirline[code]),
      };
    });
  }

  getDamagedULDs(airlineCode) {
    return this.getULDs(airlineCode).filter((item) => Boolean(item.damaged));
  }

  getAllDamagedULDs() {
    const all = [];
    for (const code of this.state.airlines) {
      for (const item of this.getDamagedULDs(code)) {
        all.push(item);
      }
    }
    return all;
  }

  addULD(airlineCode, rawSerial, method = 'keypad', { damaged = false } = {}) {
    const code = normalizeAirlineCode(airlineCode);
    const serial = normalizeSerial(rawSerial);

    if (!isValidAirlineCode(code)) {
      return { ok: false, reason: 'invalid_airline', message: 'Invalid airline code' };
    }
    if (!isValidSerial(serial)) {
      return { ok: false, reason: 'invalid_serial', message: 'Enter 4 or 5 digits' };
    }

    if (!this.state.airlines.includes(code)) {
      this.state.airlines = [...this.state.airlines, code].sort();
    }

    const list = this.getULDs(code);
    const dupIndex = list.findIndex((item) => item.serial === serial);
    if (dupIndex !== -1) {
      return {
        ok: false,
        reason: 'duplicate',
        duplicateIndex: dupIndex,
        message: `Duplicate: ${DEFAULT_ULD_TYPE}${serial}${code} already logged (#${dupIndex + 1})`,
      };
    }

    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      serial,
      uldType: DEFAULT_ULD_TYPE,
      airlineCode: code,
      damaged: Boolean(damaged),
      addedAt: new Date().toISOString(),
      method,
    };

    const nextList = [...list, record];
    this.state.uldsByAirline = {
      ...this.state.uldsByAirline,
      [code]: nextList,
    };

    // If a physical tally was set and serials just caught up or passed it, clear the override
    const manual = this.getManualTally(code);
    if (manual !== null && nextList.length >= manual) {
      const nextManual = { ...this.state.manualTallyByAirline };
      delete nextManual[code];
      this.state.manualTallyByAirline = nextManual;
    }

    this.notify();
    return { ok: true, record };
  }

  toggleULDDamaged(airlineCode, id) {
    const list = this.getULDs(airlineCode);
    let updated = null;
    const nextList = list.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, damaged: !item.damaged };
      return updated;
    });
    if (!updated) return null;
    this.state.uldsByAirline = {
      ...this.state.uldsByAirline,
      [airlineCode]: nextList,
    };
    this.notify();
    return updated;
  }

  removeULD(airlineCode, id) {
    const list = this.getULDs(airlineCode);
    const nextList = list.filter((item) => item.id !== id);
    this.state.uldsByAirline = {
      ...this.state.uldsByAirline,
      [airlineCode]: nextList,
    };
    this.notify();
  }

  undoLastULD(airlineCode) {
    const list = this.getULDs(airlineCode);
    if (list.length === 0) return null;
    const removed = list[list.length - 1];
    this.state.uldsByAirline = {
      ...this.state.uldsByAirline,
      [airlineCode]: list.slice(0, -1),
    };
    this.notify();
    return removed;
  }

  clearAirline(airlineCode) {
    const nextUlds = { ...this.state.uldsByAirline };
    delete nextUlds[airlineCode];
    const nextManual = { ...this.state.manualTallyByAirline };
    delete nextManual[airlineCode];
    const nextCorr = { ...this.state.correctionByAirline };
    delete nextCorr[airlineCode];

    this.state.uldsByAirline = nextUlds;
    this.state.manualTallyByAirline = nextManual;
    this.state.correctionByAirline = nextCorr;
    this.notify();
  }

  clearAllStock() {
    this.state.uldsByAirline = {};
    this.state.manualTallyByAirline = {};
    this.state.correctionByAirline = {};
    this.state.scmRequiredByAirline = {};
    this.notify();
  }

  adjustTally(airlineCode, delta) {
    const current = this.getEffectiveCount(airlineCode);
    const next = Math.max(0, current + delta);
    const serialCount = this.getULDs(airlineCode).length;

    const nextManual = { ...this.state.manualTallyByAirline };
    if (next === serialCount) {
      delete nextManual[airlineCode];
    } else {
      nextManual[airlineCode] = next;
    }
    this.state.manualTallyByAirline = nextManual;
    this.notify();
  }

  addAirline(rawCode) {
    const code = normalizeAirlineCode(rawCode);
    if (!isValidAirlineCode(code)) {
      return { ok: false, message: 'Use a 2-character IATA code (e.g. QR, EY, J2)' };
    }
    if (this.state.airlines.includes(code)) {
      return { ok: false, message: `${code} is already in your list` };
    }
    this.state.airlines = [...this.state.airlines, code].sort();
    this.notify();
    return { ok: true, code };
  }

  removeAirline(code) {
    this.state.airlines = this.state.airlines.filter((c) => c !== code);
    const nextUlds = { ...this.state.uldsByAirline };
    delete nextUlds[code];
    const nextManual = { ...this.state.manualTallyByAirline };
    delete nextManual[code];
    const nextScm = { ...this.state.scmRequiredByAirline };
    delete nextScm[code];
    this.state.uldsByAirline = nextUlds;
    this.state.manualTallyByAirline = nextManual;
    this.state.scmRequiredByAirline = nextScm;
    this.notify();
  }

  toggleSCMRequired(airlineCode) {
    const next = { ...this.state.scmRequiredByAirline };
    if (next[airlineCode]) {
      delete next[airlineCode];
    } else {
      next[airlineCode] = true;
    }
    this.state.scmRequiredByAirline = next;
    this.notify();
    return Boolean(next[airlineCode]);
  }

  clearAllSCMRequired() {
    this.state.scmRequiredByAirline = {};
    this.notify();
  }

  setCorrection(airlineCode, enabled) {
    this.state.correctionByAirline = {
      ...this.state.correctionByAirline,
      [airlineCode]: Boolean(enabled),
    };
    this.notify();
  }

  updateSettings(patch) {
    const next = { ...this.state.settings, ...patch };
    if (patch.station !== undefined) {
      next.station = normalizeStationCode(patch.station) || 'LHR';
    }
    if (patch.time !== undefined) {
      next.time = normalizeTime(patch.time);
    }
    this.state.settings = next;
    this.notify();
  }

  saveSnapshot({ airlineCode, subject, body, totalCount }) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(),
      airlineCode,
      subject,
      body,
      totalCount,
    };
    this.state.history = [entry, ...this.state.history].slice(0, 40);
    this.notify();
    return entry;
  }

  deleteHistoryItem(id) {
    this.state.history = this.state.history.filter((h) => h.id !== id);
    this.notify();
  }
}

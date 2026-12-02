/**
 * Pure IATA SCM (Stock Control Message) formatting and ULD OCR parsing utilities.
 * Designed with zero DOM dependencies so it ports 1-to-1 to a Swift `SCMFormatter` struct.
 */

export const DEFAULT_ULD_TYPE = 'AKE';
export const MAX_ULDS_PER_LINE = 5;

const MONTHS_SHORT = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

/**
 * Format a Date (or YYYY-MM-DD string) into IATA DDMMM (e.g. "30NOV")
 * and subject date DD MMM YY (e.g. "30 NOV 26").
 */
export function formatDateParts(dateInput) {
  let date;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split('-').map(Number);
    date = new Date(y, m - 1, d);
  } else if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) {
    date = dateInput;
  } else {
    date = new Date();
  }

  const dd = String(date.getDate()).padStart(2, '0');
  const mmm = MONTHS_SHORT[date.getMonth()];
  const yy = String(date.getFullYear()).slice(-2);

  return {
    scmDate: `${dd}${mmm}`,           // 30NOV
    subjectDate: `${dd} ${mmm} ${yy}`, // 30 NOV 26
    isoDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${dd}`,
  };
}

/**
 * Normalize a 4-digit HHMM time string (e.g. "0600").
 */
export function normalizeTime(timeStr) {
  const digits = String(timeStr || '').replace(/\D/g, '').slice(0, 4);
  if (digits.length === 4) {
    const hh = Math.min(23, Number(digits.slice(0, 2)));
    const mm = Math.min(59, Number(digits.slice(2, 4)));
    return `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`;
  }
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
}

/**
 * Validate and normalize a ULD serial number (4 to 5 digits).
 */
export function normalizeSerial(raw) {
  return String(raw || '').replace(/\D/g, '').slice(0, 5);
}

export function isValidSerial(serial) {
  return /^\d{4,5}$/.test(serial);
}

/**
 * Validate and normalize a 2-character IATA airline code (alphanumeric, e.g. VN, J2, R7).
 */
export function normalizeAirlineCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 2);
}

export function isValidAirlineCode(code) {
  return /^[A-Z0-9]{2}$/.test(code);
}

/**
 * Validate and normalize a 3-letter IATA station code (e.g. LHR).
 */
export function normalizeStationCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
}

/**
 * Build an IATA SCM email subject line.
 * Example: "VN SCM 30 NOV 26" or "VN SCM 30 NOV 26 ***CORRECTION***"
 */
export function formatSCMSubject({ airlineCode, date, isCorrection = false }) {
  const code = normalizeAirlineCode(airlineCode) || 'XX';
  const { subjectDate } = formatDateParts(date);
  return `${code} SCM ${subjectDate}${isCorrection ? ' ***CORRECTION***' : ''}`;
}

/**
 * Build a standard IATA SCM message body (no default signature).
 * Example:
 * LHR.30NOV/0600
 * .AKE51937VN/50251VN/55313VN/51496VN/50366VN.T05
 *
 * TOTAL : 5
 */
export function formatSCMMessage({
  station = 'LHR',
  date,
  time = '0600',
  airlineCode,
  ulds = [],
  uldType = DEFAULT_ULD_TYPE,
}) {
  const cleanStation = normalizeStationCode(station) || 'LHR';
  const { scmDate } = formatDateParts(date);
  const cleanTime = normalizeTime(time);
  const cleanOwner = normalizeAirlineCode(airlineCode);
  const header = `${cleanStation}.${scmDate}/${cleanTime}`;

  // Group by ULD type (currently all AKE, ready for future multi-type support)
  const grouped = new Map();
  for (const item of ulds) {
    const type = (item.uldType || uldType || DEFAULT_ULD_TYPE).toUpperCase();
    const serial = normalizeSerial(item.serial);
    const owner = normalizeAirlineCode(item.airlineCode || cleanOwner);
    if (!isValidSerial(serial) || !isValidAirlineCode(owner)) continue;
    if (!grouped.has(type)) grouped.set(type, []);
    grouped.get(type).push({ serial, owner });
  }

  const bodyLines = [];
  let totalCount = 0;

  for (const [type, entries] of grouped.entries()) {
    for (let i = 0; i < entries.length; i += MAX_ULDS_PER_LINE) {
      const chunk = entries.slice(i, i + MAX_ULDS_PER_LINE);
      const joined = chunk.map((u) => `${u.serial}${u.owner}`).join('/');
      const lineTotal = String(chunk.length).padStart(2, '0');
      bodyLines.push(`.${type}${joined}.T${lineTotal}`);
      totalCount += chunk.length;
    }
  }

  if (bodyLines.length === 0) {
    return {
      text: `${header}\nNIL\n\nTOTAL : 0`,
      lineCount: 0,
      totalCount: 0,
      isEmpty: true,
    };
  }

  return {
    text: `${header}\n${bodyLines.join('\n')}\n\nTOTAL : ${totalCount}`,
    lineCount: bodyLines.length,
    totalCount,
    isEmpty: false,
  };
}

/**
 * Fix common OCR letter-to-digit confusions inside the numeric serial slot.
 */
function fixOcrSerialDigits(token) {
  const map = {
    O: '0', Q: '0', D: '0',
    I: '1', L: '1', '|': '1',
    Z: '2',
    S: '5',
    G: '6',
    T: '7',
    B: '8',
  };
  return token
    .toUpperCase()
    .split('')
    .map((ch) => (map[ch] !== undefined ? map[ch] : ch))
    .join('');
}

/**
 * Extract ULD candidates from OCR text, pasted SCM messages, or iOS Live Text scans.
 * Returns deduplicated list of { uldType, serial, airlineCode, source }.
 */
export function parseULDCodesFromText(rawText, defaultAirlineCode = '') {
  if (!rawText || typeof rawText !== 'string') return [];

  const text = rawText.toUpperCase();
  const found = [];
  const seenKeys = new Set();
  const seenExplicitSerials = new Set();
  const fallbackOwner = normalizeAirlineCode(defaultAirlineCode);

  const pushCandidate = (serial, airlineCode, source, isExplicitOwner = true) => {
    const cleanSerial = normalizeSerial(serial);
    const cleanOwner = normalizeAirlineCode(airlineCode || fallbackOwner);
    if (!isValidSerial(cleanSerial) || !isValidAirlineCode(cleanOwner)) return;
    if (!isExplicitOwner && seenExplicitSerials.has(cleanSerial)) return;
    const key = `${DEFAULT_ULD_TYPE}-${cleanSerial}-${cleanOwner}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    if (isExplicitOwner) seenExplicitSerials.add(cleanSerial);
    found.push({
      uldType: DEFAULT_ULD_TYPE,
      serial: cleanSerial,
      airlineCode: cleanOwner,
      source,
    });
  };

  // 1. Parse formatted SCM lines like .AKE51937VN/50251VN/55313VN.T03
  const scmLineRegex = /\.?AKE([A-Z0-9/.\s-]+?)(?:\.T\d{2}|$)/gm;
  let scmMatch;
  while ((scmMatch = scmLineRegex.exec(text)) !== null) {
    const segment = scmMatch[1];
    // Split on slash or accidental period between ULD tokens (handles typos like .50366VN)
    const tokens = segment.split(/[\/.\s]+/).filter(Boolean);
    for (const tok of tokens) {
      const m = tok.match(/^([0-9OQDIILZSTGB]{4,5})([A-Z0-9]{2})$/);
      if (m) {
        const serial = fixOcrSerialDigits(m[1]);
        if (isValidSerial(serial)) {
          pushCandidate(serial, m[2], 'scm', true);
        }
      }
    }
  }

  // 2. Parse full stenciled ULD codes with optional spaces/hyphens: "AKE 51937 VN", "AKE-51937-VN"
  const fullRegex = /\bAKE[\s\-_]*([0-9OQDILZSTGB]{4,5})[\s\-_]*([A-Z0-9]{2})\b/g;
  let fullMatch;
  while ((fullMatch = fullRegex.exec(text)) !== null) {
    const serial = fixOcrSerialDigits(fullMatch[1]);
    if (isValidSerial(serial)) {
      pushCandidate(serial, fullMatch[2], 'full', true);
    }
  }

  // 3. Parse serial + owner pairs like "51937VN" or "51937 VN"
  const serialOwnerRegex = /\b([0-9]{4,5})[\s\-]?([A-Z][A-Z0-9]|[0-9][A-Z])\b/g;
  let soMatch;
  while ((soMatch = serialOwnerRegex.exec(text)) !== null) {
    const candidateOwner = soMatch[2];
    if (/^T\d$/.test(candidateOwner)) continue;
    pushCandidate(soMatch[1], candidateOwner, 'pair', true);
  }

  // 4. Parse "AKE 51937" without visible owner code (assign to active airline if available)
  if (fallbackOwner) {
    const typeSerialRegex = /\bAKE[\s\-_]*([0-9OQDILZSTGB]{4,5})\b/g;
    let m;
    while ((m = typeSerialRegex.exec(text)) !== null) {
      const serial = fixOcrSerialDigits(m[1]);
      if (isValidSerial(serial)) {
        pushCandidate(serial, fallbackOwner, 'prefix', false);
      }
    }
  }

  // 5. If nothing found yet and we have a default airline, extract standalone 5-digit serials
  if (found.length === 0 && fallbackOwner) {
    const bareSerialRegex = /\b(\d{5})\b/g;
    let bareMatch;
    while ((bareMatch = bareSerialRegex.exec(text)) !== null) {
      pushCandidate(bareMatch[1], fallbackOwner, 'serial', false);
    }
  }

  return found;
}

/**
 * Generate a compact all-airlines count summary text.
 */
export function formatDailySummary({ station = 'LHR', date, time = '0600', airlines = [] }) {
  const cleanStation = normalizeStationCode(station) || 'LHR';
  const { scmDate } = formatDateParts(date);
  const cleanTime = normalizeTime(time);

  const lines = [`${cleanStation} ULD COUNT ${scmDate}/${cleanTime}`, ''];
  let grandTotal = 0;

  for (const item of airlines) {
    const count = item.effectiveCount;
    grandTotal += count;
    const detail =
      item.manualTally !== null && item.manualTally !== item.serialCount
        ? ` (${item.serialCount} serials)`
        : '';
    lines.push(`${item.code} : ${count}${detail}`);
  }

  lines.push('', `TOTAL : ${grandTotal}`);
  return lines.join('\n');
}

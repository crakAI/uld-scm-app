/**
 * Pure IATA SCM (Stock Control Message) formatting utilities.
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
 * and subject date DD MMM YY (e.g. "30 NOV 26") using UTC per AHM 423.
 */
export function formatDateParts(dateInput) {
  let year;
  let monthIndex;
  let day;

  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split('-').map(Number);
    year = y;
    monthIndex = m - 1;
    day = d;
  } else {
    const date =
      dateInput instanceof Date && !Number.isNaN(dateInput.getTime())
        ? dateInput
        : new Date();
    year = date.getUTCFullYear();
    monthIndex = date.getUTCMonth();
    day = date.getUTCDate();
  }

  const dd = String(day).padStart(2, '0');
  const mmm = MONTHS_SHORT[monthIndex];
  const yy = String(year).slice(-2);

  return {
    scmDate: `${dd}${mmm}`,           // 30NOV
    subjectDate: `${dd} ${mmm} ${yy}`, // 30 NOV 26
    isoDate: `${year}-${String(monthIndex + 1).padStart(2, '0')}-${dd}`,
  };
}

/**
 * Normalize a 4-digit UTC HHMM time string (e.g. "0600").
 */
export function normalizeTime(timeStr) {
  const digits = String(timeStr || '').replace(/\D/g, '').slice(0, 4);
  if (digits.length === 4) {
    const hh = Math.min(23, Number(digits.slice(0, 2)));
    const mm = Math.min(59, Number(digits.slice(2, 4)));
    return `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`;
  }
  const now = new Date();
  return `${String(now.getUTCHours()).padStart(2, '0')}${String(now.getUTCMinutes()).padStart(2, '0')}`;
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
 * Build a strict IATA AHM 423 Stock Control Message (SCM) body (UTC, no blank lines).
 * Example:
 * SCM
 * LHR.30NOV/0600
 * .AKE.51937VN/50251VN/55313VN/51496VN/50366VN.T05
 * SI TOTAL 5
 * DAMAGED AKE51937VN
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
  const damagedIds = [];
  for (const item of ulds) {
    const type = (item.uldType || uldType || DEFAULT_ULD_TYPE).toUpperCase();
    const serial = normalizeSerial(item.serial);
    const owner = normalizeAirlineCode(item.airlineCode || cleanOwner);
    if (!isValidSerial(serial) || !isValidAirlineCode(owner)) continue;
    if (!grouped.has(type)) grouped.set(type, []);
    grouped.get(type).push({ serial, owner });
    if (item.damaged) {
      damagedIds.push(`${type}${serial}${owner}`);
    }
  }

  const bodyLines = [];
  let totalCount = 0;

  for (const [type, entries] of grouped.entries()) {
    for (let i = 0; i < entries.length; i += MAX_ULDS_PER_LINE) {
      const chunk = entries.slice(i, i + MAX_ULDS_PER_LINE);
      const joined = chunk.map((u) => `${u.serial}${u.owner}`).join('/');
      const lineTotal = String(chunk.length).padStart(2, '0');
      bodyLines.push(`.${type}.${joined}.T${lineTotal}`);
      totalCount += chunk.length;
    }
  }

  if (bodyLines.length === 0) {
    return {
      text: `SCM\n${header}\n.NIL`,
      lineCount: 0,
      totalCount: 0,
      damagedCount: 0,
      isEmpty: true,
    };
  }

  const siLines = [`SI TOTAL ${totalCount}`];
  for (let i = 0; i < damagedIds.length; i += MAX_ULDS_PER_LINE) {
    const chunk = damagedIds.slice(i, i + MAX_ULDS_PER_LINE);
    siLines.push(`DAMAGED ${chunk.join(' ')}`);
  }

  return {
    text: `SCM\n${header}\n${bodyLines.join('\n')}\n${siLines.join('\n')}`,
    lineCount: bodyLines.length,
    totalCount,
    damagedCount: damagedIds.length,
    isEmpty: false,
  };
}

/**
 * Build a Damaged AKE email subject line.
 * Example: "VN DAMAGED AKE 30 NOV 26" or "LHR DAMAGED AKE 30 NOV 26"
 */
export function formatDamagedSubject({ station = 'LHR', airlineCode = '', date }) {
  const code = normalizeAirlineCode(airlineCode);
  const cleanStation = normalizeStationCode(station) || 'LHR';
  const { subjectDate } = formatDateParts(date);
  return `${code || cleanStation} DAMAGED AKE ${subjectDate}`;
}

/**
 * Build a plain-text export of damaged AKEs (per airline or combined across all airlines).
 * Example:
 * LHR DAMAGED AKE - VN 30NOV/0600
 *
 * AKE51937VN
 * AKE50251VN
 *
 * TOTAL DAMAGED : 2
 */
export function formatDamagedList({
  station = 'LHR',
  date,
  time = '0600',
  airlineCode = '',
  ulds = [],
  uldType = DEFAULT_ULD_TYPE,
}) {
  const cleanStation = normalizeStationCode(station) || 'LHR';
  const { scmDate } = formatDateParts(date);
  const cleanTime = normalizeTime(time);
  const cleanOwner = normalizeAirlineCode(airlineCode);
  const header = cleanOwner
    ? `${cleanStation} DAMAGED AKE - ${cleanOwner} ${scmDate}/${cleanTime}`
    : `${cleanStation} DAMAGED AKE ${scmDate}/${cleanTime}`;

  const lines = [];
  for (const item of ulds) {
    if (item.damaged === false) continue;
    const type = (item.uldType || uldType || DEFAULT_ULD_TYPE).toUpperCase();
    const serial = normalizeSerial(item.serial);
    const owner = normalizeAirlineCode(item.airlineCode || cleanOwner);
    if (!isValidSerial(serial) || !isValidAirlineCode(owner)) continue;
    lines.push(`${type}${serial}${owner}`);
  }

  if (lines.length === 0) {
    return {
      text: `${header}\nNIL\n\nTOTAL DAMAGED : 0`,
      totalCount: 0,
      isEmpty: true,
    };
  }

  return {
    text: `${header}\n\n${lines.join('\n')}\n\nTOTAL DAMAGED : ${lines.length}`,
    totalCount: lines.length,
    isEmpty: false,
  };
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
  let grandDamaged = 0;

  for (const item of airlines) {
    const count = item.effectiveCount;
    const damaged = item.damagedCount || 0;
    grandTotal += count;
    grandDamaged += damaged;
    const notes = [];
    if (item.manualTally !== null && item.manualTally !== item.serialCount) {
      notes.push(`${item.serialCount} serials`);
    }
    if (damaged > 0) {
      notes.push(`${damaged} damaged`);
    }
    const detail = notes.length > 0 ? ` (${notes.join(', ')})` : '';
    lines.push(`${item.code} : ${count}${detail}`);
  }

  lines.push('', `TOTAL : ${grandTotal}`);
  if (grandDamaged > 0) {
    lines.push(`TOTAL DAMAGED : ${grandDamaged}`);
  }
  return lines.join('\n');
}

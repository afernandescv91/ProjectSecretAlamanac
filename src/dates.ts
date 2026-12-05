// Historical dates back to 3300 BC with year, month or day precision.
//
// Users see historical years (… 2 BC, 1 BC, AD 1, AD 2 …; there is no year 0).
// Internally the timeline uses a continuous number `t`: the astronomical year
// (1 BC = 0, 2 BC = -1, …) plus the fraction of that year elapsed.
// Calendar: proleptic Gregorian throughout. Historians usually write pre-1582
// European dates in the Julian calendar, so day-level dates before 1582 can
// differ by up to ~10 days (more in antiquity) from sources. To be revisited
// when events arrive in milestone 2.

export type Precision = 'year' | 'month' | 'day';

export interface HDate {
  /** Historical year: negative = BC, positive = AD, never 0. */
  year: number;
  /** 1–12 */
  month?: number;
  /** 1–31 */
  day?: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export const astro = (historicalYear: number) => (historicalYear < 0 ? historicalYear + 1 : historicalYear);
export const historical = (astroYear: number) => (astroYear <= 0 ? astroYear - 1 : astroYear);

export function isLeap(a: number): boolean {
  return (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
}
export const daysInYear = (a: number) => (isLeap(a) ? 366 : 365);

function daysInMonth(a: number, m: number) {
  return m === 2 ? (isLeap(a) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

/** Start of the given date as a continuous timeline value. */
export function toT(d: HDate): number {
  const a = astro(d.year);
  const m = d.month ?? 1;
  const day = d.day ?? 1;
  const doy = CUM[m - 1] + (m > 2 && isLeap(a) ? 1 : 0) + (day - 1);
  return a + doy / daysInYear(a);
}

export function fromT(t: number): Required<HDate> {
  const a = Math.floor(t);
  const doy = Math.min(daysInYear(a) - 1, Math.floor((t - a) * daysInYear(a) + 1e-9));
  let m = 1;
  let rest = doy;
  while (m < 12 && rest >= daysInMonth(a, m)) {
    rest -= daysInMonth(a, m);
    m++;
  }
  return { year: historical(a), month: m, day: rest + 1 };
}

export function formatYearOnly(year: number): string {
  return year < 0 ? `${-year} BC` : `AD ${year}`;
}

/** Compact year: "44 BC", "AD 800", "1453". */
export function shortYear(year: number): string {
  return year < 0 ? `${-year} BC` : year < 1000 ? `AD ${year}` : String(year);
}

export function formatT(t: number, precision: Precision): string {
  const d = fromT(t);
  const y = shortYear(d.year);
  if (precision === 'day') return `${d.day} ${MONTHS[d.month - 1]} ${y}`;
  if (precision === 'month') return `${MONTHS[d.month - 1]} ${y}`;
  return y;
}

/** Pieces for the large readout: number + era, with optional day/month prefix. */
export function readoutParts(t: number, precision: Precision) {
  const d = fromT(t);
  const prefix = precision === 'day' ? `${d.day} ${MONTHS[d.month - 1]}` : precision === 'month' ? MONTHS[d.month - 1] : '';
  return { prefix, num: String(Math.abs(d.year)), era: d.year < 0 ? 'BC' : 'AD' };
}

// ---------- Bins for the timeline graph ----------

export interface BinUnit {
  id: string;
  /** Approximate length in years, for choosing a unit. */
  years: number;
  precision: Precision;
  /** Bin start at or before t. */
  floor(t: number): number;
  next(t: number): number;
  label(t0: number): string;
}

// Year bins aligned to historical round numbers: 3000 BC–2001 BC, …, 1000 BC–1 BC,
// then AD 1–999, 1000–1999 (for n = 1000). Works in astronomical t.
const yearUnit = (n: number): BinUnit => {
  const floor = (t: number) => {
    const a = Math.floor(t);
    if (a < 1) return Math.floor((a - 1) / n) * n + 1; // BC side: starts at historical multiples of n
    return Math.max(1, Math.floor(a / n) * n);
  };
  const next = (t: number) => (t < 1 ? Math.min(t + n, 1) : (Math.floor(t / n) + 1) * n);
  return {
    id: `${n}y`,
    years: n,
    precision: 'year',
    floor,
    next,
    label: (t0) => {
      const y0 = historical(t0);
      const y1 = historical(next(t0) - 1);
      return y0 === y1 ? shortYear(y0) : `${shortYear(y0)} to ${shortYear(y1)}`;
    },
  };
};

const monthUnit: BinUnit = {
  id: 'month',
  years: 1 / 12,
  precision: 'month',
  floor: (t) => {
    const d = fromT(t);
    return toT({ year: d.year, month: d.month });
  },
  next: (t) => {
    const d = fromT(t + 1e-7);
    return d.month === 12 ? toT({ year: d.year === -1 ? 1 : d.year + 1, month: 1 }) : toT({ year: d.year, month: d.month + 1 });
  },
  label: (t0) => formatT(t0, 'month'),
};

const dayUnit: BinUnit = {
  id: 'day',
  years: 1 / 365.2425,
  precision: 'day',
  floor: (t) => {
    const a = Math.floor(t);
    const n = daysInYear(a);
    return a + Math.floor((t - a) * n + 1e-9) / n;
  },
  next: (t) => {
    const a = Math.floor(t + 1e-9);
    const n = daysInYear(a);
    const k = Math.round((t - a) * n) + 1;
    return k >= n ? a + 1 : a + k / n;
  },
  label: (t0) => formatT(t0, 'day'),
};

export const UNITS: BinUnit[] = [
  yearUnit(1000), yearUnit(500), yearUnit(250), yearUnit(100), yearUnit(50), yearUnit(25),
  yearUnit(10), yearUnit(5), yearUnit(2), yearUnit(1), monthUnit, dayUnit,
];

/** The finest unit that keeps the number of bins at or below `maxBins`. */
export function pickUnit(span: number, maxBins: number): BinUnit {
  let pick = UNITS[0];
  for (const u of UNITS) if (span / u.years <= maxBins) pick = u;
  return pick;
}

export function binsFor(lo: number, hi: number, unit: BinUnit): [number, number][] {
  const out: [number, number][] = [];
  let t = unit.floor(lo);
  let guard = 0;
  while (t < hi && guard++ < 5000) {
    const n = unit.next(t);
    out.push([t, n]);
    t = n;
  }
  return out;
}

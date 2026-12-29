// Dates are handled as local "YYYY-MM-DD" strings. toISOString() is avoided on
// purpose: it converts to UTC and shifts the day for users east of Greenwich.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const MIN_DATE = '2000-01-01';
export const MAX_DATE = '2099-12-31';

export interface DateRange {
  start: string;
  end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isValidDate(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= MIN_DATE && iso <= MAX_DATE && toISODate(fromISODate(iso)) === iso;
}

/** Tab name for a date, e.g. "2027-01-15" -> "Jan'27" */
export function monthTabName(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]}'${pad(y % 100)}`;
}

/** "Jan'27" -> "2027-01"; null for any other tab or cell text. */
export function parseMonthTab(name: string): string | null {
  const match = /^([A-Z][a-z]{2})'(\d{2})$/.exec(name.trim());
  const month = match ? MONTHS.indexOf(match[1]) + 1 : 0;
  return match && month ? `20${match[2]}-${pad(month)}` : null;
}

/** Every monthly tab name a range touches, oldest first. */
export function monthTabsInRange({ start, end }: DateRange): string[] {
  const tabs: string[] = [];
  const last = fromISODate(end);
  const cursor = fromISODate(start);
  cursor.setDate(1);
  while (cursor <= last) {
    tabs.push(monthTabName(toISODate(cursor)));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return tabs;
}

/** Monday to Sunday around today. */
export function currentWeek(today = new Date()): DateRange {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return { start: toISODate(monday), end: toISODate(sunday) };
}

export function currentMonth(today = new Date()): DateRange {
  return {
    start: toISODate(new Date(today.getFullYear(), today.getMonth(), 1)),
    end: toISODate(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  };
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${pad(d)} ${MONTHS[m - 1]} ${y}`;
}

// Google Sheets stores dates as days since 1899-12-30.
const SHEETS_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

export function toSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (Date.UTC(y, m - 1, d) - SHEETS_EPOCH) / DAY_MS;
}

export function fromSerial(serial: number): string {
  return new Date(SHEETS_EPOCH + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);
}

/** Reads a date cell, including ones typed by hand into the sheet (ISO or dd/mm/yyyy). */
export function parseCellDate(value: unknown): string | null {
  if (typeof value === 'number') return fromSerial(value);
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  const iso = dmy ? `${dmy[3]}-${pad(Number(dmy[2]))}-${pad(Number(dmy[1]))}` : text;
  return isValidDate(iso) ? iso : null;
}

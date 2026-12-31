// Picks merchant, date and total out of the text of a bill.
import { toISODate } from '../lib/dates';
import { makeDate, monthNumber } from './smartParser';

export interface Receipt {
  particulars?: string;
  date?: string;
  amount?: number;
}

const FIGURE = /(?:₹|\brs\.?|\binr\b)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d%])/gi;

const figures = (line: string) =>
  [...line.matchAll(FIGURE)]
    .map((m) => Number(m[1].replace(/,/g, '')))
    .filter((value) => value > 0 && value < 10_000_000);

// Best first.
const TOTAL_LABELS = [
  /grand\s*total/i,
  /(?:net|total)\s*(?:amount\s*)?payable|amount\s*(?:payable|due)|net\s*(?:amount|amt|total)|bill\s*(?:amount|total)/i,
  /(?<!sub[\s-]?)\btotal\b(?!\s*(?:qty|quantity|items?|tax|gst|cgst|sgst|savings?|discount))/i,
  /\b(?:amount\s*paid|paid)\b/i,
];

function findTotal(lines: string[]): number | undefined {
  for (const label of TOTAL_LABELS) {
    // The last match: the final total comes after any intermediate ones.
    for (let i = lines.length - 1; i >= 0; i--) {
      const match = label.exec(lines[i]);
      if (!match) continue;
      const after = figures(lines[i].slice(match.index + match[0].length));
      const value = after.pop() ?? figures(lines[i + 1] ?? '').pop();
      if (value !== undefined) return value;
    }
  }
  // Otherwise the largest figure written like money, skipping ids and phone numbers.
  const money = lines
    .filter((line) => !/(gstin|phone|mobile|\bph\b|tel|invoice|bill\s*no|order|txn|utr|a\/c|fssai|pin)/i.test(line))
    .flatMap((line) => [...line.matchAll(/(?:₹|\brs\.?|\binr\b)\s*[\d,]+(?:\.\d{1,2})?|\b[\d,]*\d\.\d{2}\b/gi)])
    .flatMap((m) => figures(m[0]));
  return money.length ? Math.max(...money) : undefined;
}

function findDate(text: string, today: Date): string | undefined {
  const formats: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => makeDate(+m[3], +m[2], +m[1], today)],
    [/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/g, (m) => makeDate(+m[1], +m[2], +m[3], today)],
    [
      /\b(\d{1,2})[-\s]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s,']*(20\d{2}|\d{2})\b/gi,
      (m) => makeDate(+m[1], monthNumber(m[2]), +m[3], today),
    ],
  ];
  for (const [pattern, build] of formats) {
    for (const match of text.matchAll(pattern)) {
      const date = build(match);
      // A bill from the future is a misread.
      if (date && date <= toISODate(today)) return date;
    }
  }
  return undefined;
}

function findMerchant(lines: string[]): string | undefined {
  const skip = /^(?:tax\s*)?invoice|receipt|^bill\b|cash\s*memo|welcome|gstin|phone|date|original|duplicate/i;
  const title = lines.slice(0, 8).find((line) => {
    const letters = line.replace(/[^a-z]/gi, '').length;
    return letters >= 3 && letters >= line.replace(/\s/g, '').length * 0.6 && !skip.test(line);
  });
  return title?.replace(/^[^a-z0-9]+|[^a-z0-9.)]+$/gi, '').slice(0, 80) || undefined;
}

export function parseReceipt(text: string, today = new Date()): Receipt {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return { particulars: findMerchant(lines), date: findDate(text, today), amount: findTotal(lines) };
}

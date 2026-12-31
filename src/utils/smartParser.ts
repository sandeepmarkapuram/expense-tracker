// Turns "Spent 450 on GPay for lunch yesterday" into form fields.
import type { BankAccount, TransactionType } from '../types';
import { TRANSACTION_TYPES } from '../types';
import { fromISODate, isValidDate, toISODate } from '../lib/dates';
import { aiJson, textAttempts, type AiConfig } from './aiProvider';

/** Only the fields that were recognised; the rest of the form is left alone. */
export interface ParsedEntry {
  type?: TransactionType;
  date?: string;
  particulars?: string;
  amount?: number;
  /** 'UPI' means a UPI payment without a named app */
  mode?: 'PhonePe' | 'GPay' | 'Cash' | 'Bank Transfer' | 'UPI';
  /** Label of one of the saved accounts */
  bankAccount?: string;
  spentBy?: string;
}

export interface ParserContext {
  members: string[];
  accounts: BankAccount[];
  today?: Date;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A date from parts. Without a year, the most recent past occurrence is meant. */
export function makeDate(day: number, month: number, year: number | undefined, today: Date): string | null {
  const full = year === undefined ? today.getFullYear() : year < 100 ? 2000 + year : year;
  const iso = (y: number) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (year === undefined && iso(full) > toISODate(today)) return isValidDate(iso(full - 1)) ? iso(full - 1) : null;
  return isValidDate(iso(full)) ? iso(full) : null;
}

export const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

export function parseLocally(input: string, { members, accounts, today = new Date() }: ParserContext): ParsedEntry {
  const result: ParsedEntry = {};
  /** Recognised pieces are cut out; what remains describes the purchase. */
  let rest = ` ${input.trim()} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    return match;
  };
  const daysAgo = (days: number) => {
    const date = fromISODate(toISODate(today));
    date.setDate(date.getDate() - days);
    return toISODate(date);
  };
  const setDate = (value: string | null) => {
    if (value) result.date = value;
  };

  // ---- type ----
  if (/\b(withdr[ae]w\w*|atm)\b/i.test(rest)) result.type = 'Withdraw';
  else if (/\b(deposit\w*|received|salary|credited|refund\w*|cashback|got|income)\b/i.test(rest)) result.type = 'Deposit';
  else if (/\b(spent|spend|paid|pay|bought|expense)\b/i.test(rest)) result.type = 'Expense';

  // ---- date (before the amount, so its digits are not mistaken for money) ----
  const on = '(?:\\b(?:on|dated)\\s+)?';
  let m: RegExpExecArray | null;
  if (take(/\bday before yesterday\b/i)) result.date = daysAgo(2);
  else if (take(/\byesterday\b|\blast night\b/i)) result.date = daysAgo(1);
  else if (take(/\btoday\b|\btonight\b|\bthis (?:morning|afternoon|evening)\b/i)) result.date = daysAgo(0);
  else if ((m = take(/\b(\d{1,3})\s+days?\s+ago\b/i))) result.date = daysAgo(Number(m[1]));
  else if ((m = take(new RegExp(`${on}\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b`, 'i'))))
    setDate(makeDate(Number(m[3]), Number(m[2]), Number(m[1]), today));
  else if ((m = take(new RegExp(`${on}\\b(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{4}|\\d{2}))?\\b`, 'i'))))
    setDate(makeDate(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined, today));
  else if ((m = take(new RegExp(`${on}\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(?:of\\s+)?${MONTH}\\b(?:[\\s,-]+(20\\d{2}))?`, 'i'))))
    setDate(makeDate(Number(m[1]), monthNumber(m[2]), m[3] ? Number(m[3]) : undefined, today));
  else if ((m = take(new RegExp(`${on}\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:rs|rupees|/))(?:,?\\s+(20\\d{2}))?`, 'i'))))
    setDate(makeDate(Number(m[2]), monthNumber(m[1]), m[3] ? Number(m[3]) : undefined, today));
  else if ((m = take(new RegExp(`${on}\\b(?:(last)\\s+)?(${WEEKDAYS.join('|')})\\b`, 'i')))) {
    let back = (today.getDay() - WEEKDAYS.indexOf(m[2].toLowerCase()) + 7) % 7;
    if (back === 0 && m[1]) back = 7;
    result.date = daysAgo(back);
  }

  // ---- mode ----
  const via = '(?:\\b(?:on|via|using|by|through|with|in|thru)\\s+)?';
  const modes: [NonNullable<ParsedEntry['mode']>, string][] = [
    ['PhonePe', 'phone\\s?pe'],
    ['GPay', 'g\\s?pay|google\\s?pay'],
    ['Cash', 'cash(?!\\s*back)'],
    ['Bank Transfer', 'bank transfer|net\\s?banking|neft|imps|rtgs'],
    ['UPI', 'upi'],
  ];
  for (const [mode, words] of modes) {
    // "Withdrew cash" names what was taken out, not how it was paid.
    if (result.type === 'Withdraw') break;
    if (!take(new RegExp(`${via}\\b(?:${words})\\b`, 'i'))) continue;
    result.mode ??= mode;
  }

  // ---- bank ----
  const lead = '(?:\\b(?:from|using|via|with|in|into|to|on|by)\\s+)?(?:my\\s+)?';
  const tail = '(?:\\s*(?:bank|account|a\\/c|card))*';
  const digits = take(/(?:\b(?:using|with|from|by|via|on)\s+)?(?:my\s+)?(?:(?:credit|debit)\s+)?(?:\b(?:card|account|a\/c)\s+)?(?:\b(?:ending(?:\s+(?:in|with))?|a\/c|account|card)\s*(?:no\.?\s*)?|[x*•]{2,}\s*)(\d{4})\b/i);
  const byDigits = digits && accounts.find((a) => a.last4 === digits[1]);
  if (byDigits) result.bankAccount = byDigits.label;
  // Longest first, so "HDFC Salary" beats "HDFC".
  for (const account of [...accounts].sort((a, b) => b.bankName.length - a.bankName.length)) {
    const short = account.bankName.replace(/\s*bank\s*/i, ' ').trim() || account.bankName;
    const name = new RegExp(`${lead}\\b${escapeRegex(short)}\\b${tail}(?:\\s*\\b${account.last4}\\b)?`, 'i');
    if (!take(name)) continue;
    result.bankAccount ??= account.label;
    break;
  }

  // ---- member ----
  for (const member of [...members].sort((a, b) => b.length - a.length)) {
    const name = escapeRegex(member);
    const actor = take(new RegExp(`\\b(?:(?:spent|paid)\\s+by|by)\\s+${name}\\b|\\b${name}(?=\\s+(?:spent|paid|bought|withdr|deposit|received|got))`, 'i'));
    if (actor) {
      result.spentBy = member;
      break;
    }
    // "Lunch with Asha" stays in the description.
    if (new RegExp(`\\b${name}\\b`, 'i').test(input)) result.spentBy ??= member;
  }

  // ---- amount ----
  const num = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  const scale = '(?:\\s*(k|thousand|lakhs?|lacs?)\\b)?';
  const lead2 = '(?:\\b(?:of|for)\\s+)?';
  const patterns = [
    new RegExp(`${lead2}(?:₹|\\brs\\.?|\\binr\\b)\\s*${num}${scale}`, 'i'),
    new RegExp(`${lead2}\\b${num}${scale}\\s*(?:rupees?|rs\\b|inr\\b|\\/-|₹)`, 'i'),
    new RegExp(`\\b(?:spent|paid|pay|received|got|withdr[ae]w|withdrawn|deposited|amount)\\s+${num}${scale}`, 'i'),
    new RegExp(`(?<![\\w.])${num}${scale}(?![\\w%])`, 'i'),
  ];
  // With bare numbers only ("2 coffees 180"), the largest is the price.
  const bare = patterns[patterns.length - 1];
  const largest = [...rest.matchAll(new RegExp(bare.source, 'gi'))].sort(
    (a, b) => Number(b[1].replace(/,/g, '')) - Number(a[1].replace(/,/g, '')),
  )[0];
  if (largest) patterns[patterns.length - 1] = new RegExp(`(?<![\\w.,])${escapeRegex(largest[0])}(?![\\w%]|,\\d)`, 'i');
  for (const pattern of patterns) {
    const found = take(pattern);
    if (!found) continue;
    const [, figure, unitWord] = found.length > 1 ? found : largest!;
    const unit = unitWord?.toLowerCase();
    const factor = !unit ? 1 : unit === 'k' || unit === 'thousand' ? 1000 : 100000;
    const value = Math.round(Number(figure.replace(/,/g, '')) * factor * 100) / 100;
    if (value > 0) result.amount = value;
    break;
  }

  // ---- particulars: whatever is left, minus filler ----
  const filler = /^(?:i|we|have|has|had|spent|spend|paid|pay|bought|expense|received|got|withdraw|withdrew|withdrawn|of|for|on|at|to|the|a|an|and|via|using|by|from|with|in|is|was|rupees|rs)$/i;
  const words = rest.replace(/[,;!?]+|\.(?=\s|$)/g, ' ').split(/\s+/).filter(Boolean);
  while (words.length && filler.test(words[0])) words.shift();
  while (words.length && filler.test(words[words.length - 1])) words.pop();
  let particulars = words.join(' ');
  if (result.type === 'Withdraw' && /^(?:atm|cash|atm cash|cash atm)?$/i.test(particulars)) particulars = 'ATM Withdrawal';
  if (particulars) result.particulars = particulars[0].toUpperCase() + particulars.slice(1);
  if (result.amount !== undefined) result.type ??= 'Expense';
  return result;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    type: { type: 'STRING', enum: [...TRANSACTION_TYPES] },
    date: { type: 'STRING', description: 'YYYY-MM-DD' },
    particulars: { type: 'STRING' },
    amount: { type: 'NUMBER' },
    mode: { type: 'STRING', enum: ['PhonePe', 'GPay', 'Cash', 'Bank Transfer', 'UPI'] },
    bankHint: { type: 'STRING' },
    spentBy: { type: 'STRING' },
  },
  required: ['type'],
};

function buildPrompt(input: string, context: ParserContext): string {
  const today = context.today ?? new Date();
  return [
    'Extract one personal finance transaction from the text below. Currency is INR.',
    `Today is ${toISODate(today)} (${WEEKDAYS[today.getDay()]}). Resolve relative dates against it.`,
    `People: ${JSON.stringify(context.members)}. Set spentBy only if one of them is named as doing it.`,
    `Bank accounts: ${JSON.stringify(context.accounts.map((a) => a.label))}. Set bankHint to the matching one, if any.`,
    'particulars is a short description of what it was for. Omit any field the text does not say.',
    `Text: ${JSON.stringify(input)}`,
  ].join('\n');
}

function toEntry(data: Record<string, unknown>, context: ParserContext): ParsedEntry {
  // The model's answer is checked like any other input.
  const word = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const hint = word(data.bankHint).toLowerCase();
  const account =
    hint &&
    context.accounts.find(
      (a) => a.label.toLowerCase() === hint || hint.includes(a.bankName.toLowerCase()) || hint.includes(a.last4),
    );
  const amount = Math.round(Number(data.amount) * 100) / 100;
  return {
    type: TRANSACTION_TYPES.find((t) => same(t, word(data.type))),
    date: isValidDate(word(data.date)) ? word(data.date) : undefined,
    particulars: word(data.particulars).slice(0, 200) || undefined,
    amount: amount > 0 ? amount : undefined,
    mode: (['PhonePe', 'GPay', 'Cash', 'Bank Transfer', 'UPI'] as const).find((m) => same(m, word(data.mode))),
    bankAccount: account ? account.label : undefined,
    spentBy: context.members.find((m) => same(m, word(data.spentBy))),
  };
}

/** An answer with no usable field counts as a failed one. */
function usableEntry(data: Record<string, unknown>, context: ParserContext): ParsedEntry | null {
  const entry = toEntry(data, context);
  return entry.amount !== undefined || entry.particulars ? entry : null;
}

/** Uses the chosen AI provider when it has a key, and the local rules otherwise or if it fails. */
export async function parseEntry(
  input: string,
  context: ParserContext,
  ai: AiConfig,
): Promise<{ entry: ParsedEntry; warning?: string }> {
  const attempts = textAttempts(ai);
  if (attempts.length === 0) return { entry: parseLocally(input, context) };
  const { value, failure } = await aiJson(attempts, buildPrompt(input, context), SCHEMA, (data) => usableEntry(data, context));
  if (value) return { entry: value };
  return { entry: parseLocally(input, context), warning: `${failure} Used on-device parsing.` };
}

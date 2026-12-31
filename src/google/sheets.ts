import {
  TRANSACTION_TYPES,
  UNSPECIFIED,
  type BankAccount,
  type SheetTransaction,
  type Spender,
  type Transaction,
  type TransactionType,
} from '../types';
import {
  monthTabName,
  parseCellDate,
  parseCellTime,
  parseMonthTab,
  toSerial,
  toTimeString,
  type DateRange,
} from '../lib/dates';
import {
  CASH,
  computeBalances,
  summarizeAccounts,
  type AccountSummary,
  type Ledger,
  type Overrides,
  type StoredBalance,
} from '../lib/balances';
import { ApiError, googleFetch } from './api';
import { getAuthState, saveSpreadsheetId } from './auth';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';

const BANK_TAB = 'Bank Accounts';
const BANK_TAB_ID = 1;
const BANK_HEADERS = ['Bank Name', 'Last 4 Digits', 'Display Label', 'Opening Balance'];
const BALANCE_TAB = 'Monthly Balances';
const BALANCE_TAB_ID = 2;
const BALANCE_HEADERS = ['Month', 'Account', 'Opening Balance', 'Closing Balance'];
const MONTH_HEADERS = ['Date', 'Particulars', 'Amount', 'Mode', 'Bank Account', 'Type', 'Spent By', 'Time'];
const TYPE_COLUMN = MONTH_HEADERS.indexOf('Type');
const TIME_COLUMN = MONTH_HEADERS.indexOf('Time');

// ---- cell helpers: typed values, so user text is never parsed as a formula ----

export const text = (value: string) => ({ userEnteredValue: { stringValue: value } });
export const header = (value: string) => ({ ...text(value), userEnteredFormat: { textFormat: { bold: true } } });
export const dateCell = (iso: string) => ({
  userEnteredValue: { numberValue: toSerial(iso) },
  userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd-mmm-yyyy' } },
});
export const amountCell = (amount: number) => ({
  userEnteredValue: { numberValue: amount },
  userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: '#,##0.00' } },
});

export const appendRow = (sheetId: number, values: object[]) => ({
  appendCells: { sheetId, rows: [{ values }], fields: 'userEnteredValue,userEnteredFormat.numberFormat' },
});

export const writeHeaders = (sheetId: number, columnIndex: number, headers: string[]) => ({
  updateCells: {
    start: { sheetId, rowIndex: 0, columnIndex },
    rows: [{ values: headers.map(header) }],
    fields: 'userEnteredValue,userEnteredFormat.textFormat',
  },
});

/** Requests that create a tab together with its header row. */
export const createTab = (sheetId: number, title: string, headers: string[]) => [
  { addSheet: { properties: { sheetId, title, gridProperties: { frozenRowCount: 1 } } } },
  writeHeaders(sheetId, 0, headers),
];

export const batchUpdate = (id: string, requests: object[]) => googleFetch(`${SHEETS}/${id}:batchUpdate`, { requests });

/** A1 range for a whole tab; apostrophes (Jan'27) must be doubled. */
const a1 = (tab: string, cells: string) => `'${tab.replace(/'/g, "''")}'!${cells}`;

export async function listTabs(id: string): Promise<Map<string, number>> {
  const data = await googleFetch<{ sheets?: { properties: { sheetId: number; title: string } }[] }>(
    `${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`,
  );
  return new Map((data.sheets ?? []).map((s) => [s.properties.title, s.properties.sheetId]));
}

// ---- locating / creating the spreadsheet ----

async function stillExists(id: string): Promise<boolean> {
  try {
    const file = await googleFetch<{ trashed?: boolean }>(`${DRIVE}/${encodeURIComponent(id)}?fields=id,trashed`);
    return !file.trashed;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    throw error; // Offline etc. must not lead to a second spreadsheet.
  }
}

async function findSpreadsheet(name: string): Promise<string | undefined> {
  const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name = '${escaped}' and mimeType = '${SPREADSHEET_MIME}' and trashed = false`,
    fields: 'files(id)',
    orderBy: 'createdTime',
    spaces: 'drive',
  });
  const data = await googleFetch<{ files?: { id: string }[] }>(`${DRIVE}?${params}`);
  return data.files?.[0]?.id;
}

async function createSpreadsheet(name: string): Promise<string> {
  const data = await googleFetch<{ spreadsheetId: string }>(SHEETS, {
    properties: { title: name },
    sheets: [
      {
        properties: { sheetId: BANK_TAB_ID, title: BANK_TAB, gridProperties: { frozenRowCount: 1 } },
        data: [{ startRow: 0, startColumn: 0, rowData: [{ values: BANK_HEADERS.map(header) }] }],
      },
    ],
  });
  return data.spreadsheetId;
}

async function locateSpreadsheet(): Promise<string> {
  const { session } = getAuthState();
  if (!session) throw new Error('You are signed out.');
  const { sub, name } = session.profile;

  if (session.spreadsheetId && (await stillExists(session.spreadsheetId))) return session.spreadsheetId;

  const title = `Expense Tracker - ${name}`;
  const id = (await findSpreadsheet(title)) ?? (await createSpreadsheet(title));
  saveSpreadsheetId(sub, id);
  return id;
}

let ready: { sub: string; promise: Promise<string> } | null = null;

/** Verified once per app load; concurrent callers share the same lookup. */
export function getSpreadsheetId(): Promise<string> {
  const sub = getAuthState().session?.profile.sub ?? '';
  if (ready?.sub !== sub) {
    const promise = locateSpreadsheet();
    ready = { sub, promise };
    promise.catch(() => {
      if (ready?.promise === promise) ready = null;
    });
  }
  return ready.promise;
}

export function resetSpreadsheetCache() {
  ready = null;
}

/** Runs an operation, re-locating the spreadsheet if it was deleted while the app was open. */
export async function withSpreadsheet<T>(operation: (id: string) => Promise<T>): Promise<T> {
  try {
    return await operation(await getSpreadsheetId());
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    resetSpreadsheetCache();
    return operation(await getSpreadsheetId());
  }
}

export async function readRows(id: string, tabs: string[], cells: string): Promise<unknown[][][]> {
  const params = new URLSearchParams({
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'SERIAL_NUMBER',
  });
  tabs.forEach((tab) => params.append('ranges', a1(tab, cells)));
  const data = await googleFetch<{ valueRanges?: { values?: unknown[][] }[] }>(
    `${SHEETS}/${id}/values:batchGet?${params}`,
  );
  return tabs.map((_, i) => data.valueRanges?.[i]?.values ?? []);
}

// ---- bank accounts ----

export const bankLabel = (bankName: string, last4: string) => `${bankName} •••• ${last4}`;

async function ensureBankTab(id: string): Promise<number> {
  const existing = (await listTabs(id)).get(BANK_TAB);
  if (existing !== undefined) {
    // Sheets made before opening balances existed need the D1 header.
    const [rows] = await readRows(id, [BANK_TAB], 'D1');
    if (!String(rows[0]?.[0] ?? '').trim()) {
      await batchUpdate(id, [writeHeaders(existing, BANK_HEADERS.indexOf('Opening Balance'), ['Opening Balance'])]);
    }
    return existing;
  }
  await batchUpdate(id, createTab(BANK_TAB_ID, BANK_TAB, BANK_HEADERS));
  return BANK_TAB_ID;
}

/** Reads a number cell, including ones typed by hand into the sheet. */
export function parseAmount(cell: unknown): number | null {
  const raw = typeof cell === 'number' ? cell : stripMoney(cell);
  const amount = raw === '' ? NaN : Number(raw);
  return Number.isFinite(amount) ? amount : null;
}

/** Drops currency symbols (₹, Rs., INR), commas and spaces. */
const stripMoney = (cell: unknown) => String(cell ?? '').replace(/₹|rs\.?|inr|,|\s/gi, '');

/** An opening balance cell: null when blank (carry forward), 0 when it holds no number. */
function parseOpening(cell: unknown): number | null {
  if (String(cell ?? '').trim() === '') return null;
  const amount = parseFloat(stripMoney(cell));
  return Number.isFinite(amount) ? amount : 0;
}

async function readBankAccounts(id: string): Promise<BankAccount[]> {
  const [rows] = await readRows(id, [BANK_TAB], 'A2:D');
  return rows.flatMap((row) => {
    const bankName = String(row[0] ?? '').trim();
    if (!bankName) return [];
    // A hand-typed 0042 arrives as the number 42.
    const last4 = String(row[1] ?? '').trim().padStart(4, '0');
    const label = String(row[2] ?? '').trim() || bankLabel(bankName, last4);
    return [{ bankName, last4, label, openingBalance: parseOpening(row[3]) ?? 0 }];
  });
}

export function listBankAccounts(): Promise<BankAccount[]> {
  return withSpreadsheet(async (id) => {
    await ensureBankTab(id);
    return readBankAccounts(id);
  });
}

/** Adds the account unless the same bank + digits is already listed. */
export function addBankAccount(bankName: string, last4: string, openingBalance = 0): Promise<BankAccount> {
  return withSpreadsheet(async (id) => {
    const sheetId = await ensureBankTab(id);
    const existing = (await readBankAccounts(id)).find(
      (a) => a.last4 === last4 && a.bankName.toLowerCase() === bankName.toLowerCase(),
    );
    if (existing) return existing;
    const account = { bankName, last4, label: bankLabel(bankName, last4), openingBalance };
    const row = [text(bankName), text(last4), text(account.label), amountCell(openingBalance)];
    await batchUpdate(id, [appendRow(sheetId, row)]);
    return account;
  });
}

// ---- transactions ----

/** Rows saved before the Type column existed are expenses, as is anything unrecognised. */
function parseType(cell: unknown): TransactionType {
  const value = String(cell ?? '').trim().toLowerCase();
  return TRANSACTION_TYPES.find((type) => type.toLowerCase() === value) ?? 'Expense';
}

const ensuring = new Map<string, Promise<number>>();

/** Returns a tab's id, creating the tab with its headers when missing. */
export function ensureTab(id: string, sheetId: number, title: string, headers: string[]): Promise<number> {
  const key = `${id}|${title}`;
  let pending = ensuring.get(key);
  if (!pending) {
    pending = (async () => {
      const existing = (await listTabs(id)).get(title);
      if (existing !== undefined) return existing;
      try {
        await batchUpdate(id, createTab(sheetId, title, headers));
        return sheetId;
      } catch (error) {
        // Another device may have created it in between.
        const created = (await listTabs(id)).get(title);
        if (created === undefined) throw error;
        return created;
      }
    })().finally(() => ensuring.delete(key));
    ensuring.set(key, pending);
  }
  return pending;
}

/**
 * Any name in the cell is kept, so rows of removed members still count. The
 * first spelling seen wins, so "sandeep" and "Sandeep" are one person.
 */
function parseSpender(cell: unknown, names: Map<string, string>): Spender {
  const value = String(cell ?? '').trim();
  if (!value) return UNSPECIFIED;
  const key = value.toLowerCase();
  if (!names.has(key)) names.set(key, value);
  return names.get(key)!;
}

/** Every distinct name in the Spent By column of the monthly tabs. */
export async function readSpenderNames(id: string): Promise<string[]> {
  const monthTabs = [...(await listTabs(id)).keys()].filter((tab) => parseMonthTab(tab));
  if (monthTabs.length === 0) return [];
  const names = new Map<string, string>();
  for (const rows of await readRows(id, monthTabs, 'G2:G')) rows.forEach((row) => parseSpender(row[0], names));
  names.delete(UNSPECIFIED.toLowerCase());
  return [...names.values()];
}

/** Rewrites Spent By in every monthly tab, in one atomic request. */
export function renameSpenders(renames: [from: string, to: string][]): Promise<void> {
  return withSpreadsheet(async (id) => {
    const sheetIds = [...(await listTabs(id))].filter(([tab]) => parseMonthTab(tab)).map(([, sheetId]) => sheetId);
    const replace = (find: string, replacement: string) =>
      sheetIds.map((sheetId) => ({
        findReplace: {
          find,
          replacement,
          matchEntireCell: true,
          range: { sheetId, startRowIndex: 1, startColumnIndex: 6, endColumnIndex: 7 },
        },
      }));
    // Through placeholders, so that swapping two names works.
    const requests = [
      ...renames.flatMap(([from], i) => replace(from, `__rename_${i}__`)),
      ...renames.flatMap(([, to], i) => replace(`__rename_${i}__`, to)),
    ];
    if (requests.length > 0) await batchUpdate(id, requests);
  });
}

/** Every row of every monthly tab. */
async function readTransactions(id: string, tabs: Map<string, number>) {
  const monthTabs = [...tabs.keys()].filter((tab) => parseMonthTab(tab));
  const transactions: SheetTransaction[] = [];
  const names = new Map<string, string>();
  /** Unreadable rows per month tab */
  const skipped = new Map<string, number>();
  if (monthTabs.length === 0) return { transactions, skipped };

  (await readRows(id, monthTabs, 'A2:H')).forEach((rows, i) => {
    // Blank rows are kept in the response, so the position gives the row number.
    for (const [index, row] of rows.entries()) {
      if (row.every((cell) => String(cell ?? '').trim() === '')) continue;
      const date = parseCellDate(row[0]);
      const amount = parseAmount(row[2]);
      if (!date || amount === null) {
        skipped.set(monthTabs[i], (skipped.get(monthTabs[i]) ?? 0) + 1);
        continue;
      }
      transactions.push({
        tabName: monthTabs[i],
        rowNumber: index + 2,
        type: parseType(row[TYPE_COLUMN]),
        date,
        amount,
        particulars: String(row[1] ?? ''),
        mode: String(row[3] ?? ''),
        bankAccount: String(row[4] ?? ''),
        spentBy: parseSpender(row[6], names),
        time: parseCellTime(row[TIME_COLUMN]),
      });
    }
  });
  return { transactions, skipped };
}

/** Tabs made by earlier versions lack the Type (F1), Spent By (G1) and/or Time (H1) headers. */
async function addMissingHeaders(id: string, tabs: Map<string, number>, names: string[]) {
  const monthTabs = names.filter((tab) => tabs.has(tab) && parseMonthTab(tab));
  if (monthTabs.length === 0) return;
  const headerRows = await readRows(id, monthTabs, 'A1:H1');
  const requests = monthTabs.flatMap((tab, i) =>
    ['Type', 'Spent By', 'Time'].flatMap((title) => {
      const column = MONTH_HEADERS.indexOf(title);
      if (String(headerRows[i][0]?.[column] ?? '').trim()) return [];
      return [writeHeaders(tabs.get(tab)!, column, [title])];
    }),
  );
  if (requests.length > 0) await batchUpdate(id, requests);
}

// ---- monthly balances ----

async function readLedger(id: string) {
  await ensureBankTab(id);
  const tabs = await listTabs(id);
  const [bankAccounts, { transactions, skipped }, storedRows] = await Promise.all([
    readBankAccounts(id),
    readTransactions(id, tabs),
    tabs.has(BALANCE_TAB) ? readRows(id, [BALANCE_TAB], 'A2:D').then(([rows]) => rows) : [],
  ]);

  const stored: StoredBalance[] = storedRows.flatMap((row, i) => {
    const month = parseMonthTab(String(row[0] ?? ''));
    const account = String(row[1] ?? '').trim();
    if (!month || !account) return [];
    return [{ month, account, opening: parseOpening(row[2]), closing: parseAmount(row[3]), rowIndex: i + 1 }];
  });

  // Accounts since removed from "Bank Accounts" keep their history.
  const accounts = new Set([
    CASH,
    ...bankAccounts.map((a) => a.label),
    ...transactions.map((t) => t.bankAccount),
    ...stored.map((row) => row.account),
  ]);
  accounts.delete('');
  const ledger: Ledger = {
    accounts: [...accounts],
    baseline: new Map(bankAccounts.map((a) => [a.label, a.openingBalance])),
    transactions,
    stored,
  };
  return { ledger, transactions, tabs, skipped };
}

/** Changes existing rows in place and appends missing ones, so nothing else in the tab is touched. */
async function writeBalances(id: string, tabs: Map<string, number>, ledger: Ledger, overrides?: Overrides) {
  const { rows } = computeBalances(ledger, overrides);
  const sheetId = tabs.get(BALANCE_TAB) ?? BALANCE_TAB_ID;
  const requests: object[] = tabs.has(BALANCE_TAB) ? [] : createTab(sheetId, BALANCE_TAB, BALANCE_HEADERS);

  for (const row of rows) {
    const old = ledger.stored.find((s) => s.month === row.month && s.account === row.account);
    const amounts = [amountCell(row.opening), amountCell(row.closing)];
    if (!old) {
      requests.push(appendRow(sheetId, [text(monthTabName(`${row.month}-01`)), text(row.account), ...amounts]));
    } else if (old.opening !== row.opening || old.closing !== row.closing) {
      requests.push({
        updateCells: {
          start: { sheetId, rowIndex: old.rowIndex, columnIndex: 2 },
          rows: [{ values: amounts }],
          fields: 'userEnteredValue,userEnteredFormat.numberFormat',
        },
      });
    }
  }
  if (requests.length > 0) await batchUpdate(id, requests);
}

// One sync at a time, or two of them would both append the same missing row.
let syncQueue: Promise<unknown> = Promise.resolve();

/** Re-reads the sheet and brings "Monthly Balances" up to date. */
function syncBalances(id: string, overrides?: Overrides) {
  const run = syncQueue.then(async () => {
    const data = await readLedger(id);
    let syncError: unknown;
    try {
      await writeBalances(id, data.tabs, data.ledger, overrides);
    } catch (error) {
      syncError = error;
    }
    return { ...data, syncError };
  });
  syncQueue = run.catch(() => {});
  return run;
}

export interface MonthStart {
  /** No transactions yet, so the starting balances can still be confirmed */
  isNew: boolean;
  balances: { account: string; opening: number }[];
}

export function fetchMonthStart(date: string): Promise<MonthStart> {
  return withSpreadsheet(async (id) => {
    const { ledger } = await readLedger(id);
    const month = date.slice(0, 7);
    const { openingOf } = computeBalances(ledger);
    return {
      isNew: !ledger.transactions.some((t) => t.date.startsWith(month)),
      balances: ledger.accounts.map((account) => ({ account, opening: openingOf(month, account) })),
    };
  });
}

/** Appends to the date's month tab. `alsoRequests` run in the same atomic request. */
async function appendToMonth(id: string, transaction: Transaction, alsoRequests: object[] = []) {
  const tab = monthTabName(transaction.date);
  const row = [
    dateCell(transaction.date),
    text(transaction.particulars),
    amountCell(transaction.amount),
    text(transaction.mode),
    text(transaction.bankAccount),
    text(transaction.type),
    text(transaction.spentBy),
    text(transaction.time ?? ''),
  ];

  const write = async () => {
    const tabs = await listTabs(id);
    const existing = tabs.get(tab);
    if (existing !== undefined) {
      await addMissingHeaders(id, tabs, [tab]);
      await batchUpdate(id, [appendRow(existing, row), ...alsoRequests]);
      return;
    }
    // Tab, headers and first row go in one atomic request. The id is derived
    // from the month (Jan 2027 -> 202701).
    const sheetId = Number(transaction.date.slice(0, 4) + transaction.date.slice(5, 7));
    await batchUpdate(id, [...createTab(sheetId, tab, MONTH_HEADERS), appendRow(sheetId, row), ...alsoRequests]);
  };

  try {
    await write();
  } catch (error) {
    // Another device may have created the tab in between; look again once.
    if (!(error instanceof ApiError && error.status === 400)) throw error;
    await write();
  }
}

/** `openings` is given for the first entry of a month and is saved before the transaction. */
export function addTransaction(transaction: Transaction, openings?: Record<string, number>): Promise<void> {
  // Taken now, before the requests below add their delay.
  const time = toTimeString(new Date());
  return withSpreadsheet(async (id) => {
    if (openings) {
      const { syncError } = await syncBalances(id, { month: transaction.date.slice(0, 7), openings });
      if (syncError) throw syncError;
    }

    await appendToMonth(id, { ...transaction, time });

    // The entry is saved. Reporting a failure now would invite a duplicate;
    // the next refresh of History syncs the balances.
    await syncBalances(id).catch(() => {});
  });
}

export interface HistoryResult {
  transactions: SheetTransaction[];
  /** Rows with an unreadable date or amount (usually hand edits). */
  skipped: number;
  balances: AccountSummary[];
  /** Set when "Monthly Balances" could not be updated */
  syncFailed: boolean;
}

export function fetchHistory(range: DateRange): Promise<HistoryResult> {
  return withSpreadsheet(async (id) => {
    const { ledger, transactions, tabs, skipped, syncError } = await syncBalances(id);
    // Cosmetic: rows are read by position, so a failure here must not hide History.
    await addMissingHeaders(id, tabs, [...tabs.keys()]).catch(() => {});
    const [first, last] = [range.start.slice(0, 7), range.end.slice(0, 7)];
    let unreadable = 0;
    for (const [tab, count] of skipped) {
      const month = parseMonthTab(tab)!;
      if (month >= first && month <= last) unreadable += count;
    }
    return {
      transactions: transactions.filter((t) => t.date >= range.start && t.date <= range.end),
      skipped: unreadable,
      balances: summarizeAccounts(ledger, range),
      syncFailed: syncError !== undefined,
    };
  });
}

// ---- editing and deleting ----

/** The requests that remove a whole row, so no blank gap is left behind. */
async function deleteRowRequests(spreadsheetId: string, tabName: string, rowNumber: number): Promise<object[]> {
  // Row 1 holds the headers.
  if (!Number.isInteger(rowNumber) || rowNumber < 2) throw new Error('That is not a transaction row.');
  const data = await googleFetch<{
    sheets?: { properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number } } }[];
  }>(`${SHEETS}/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`);
  const sheet = data.sheets?.find((s) => s.properties.title === tabName)?.properties;
  if (!sheet) throw new Error(`The "${tabName}" tab is no longer in your sheet.`);

  const { sheetId } = sheet;
  return [
    // Sheets refuses to delete the only row below a frozen header.
    ...((sheet.gridProperties?.rowCount ?? 0) <= 2 ? [{ appendDimension: { sheetId, dimension: 'ROWS', length: 1 } }] : []),
    { deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: rowNumber - 1, endIndex: rowNumber } } },
  ];
}

export async function deleteExpenseRow(spreadsheetId: string, tabName: string, rowNumber: number): Promise<void> {
  await batchUpdate(spreadsheetId, await deleteRowRequests(spreadsheetId, tabName, rowNumber));
}

/** A leading apostrophe keeps USER_ENTERED from reading text as a formula, number or date. */
const literal = (value: string) => (value === '' ? '' : `'${value}`);

/**
 * Rewrites a row in place, or moves it when the new date belongs to another month.
 * The recorded time is kept; a row without one gets the current time.
 */
export async function updateExpenseRow(
  spreadsheetId: string,
  originalTabName: string,
  rowNumber: number,
  updated: Transaction,
): Promise<void> {
  const expense = { ...updated, spentBy: updated.spentBy === UNSPECIFIED ? '' : updated.spentBy };
  const [cells] = await readRows(spreadsheetId, [originalTabName], `H${rowNumber}`);
  const recorded = cells[0]?.[0];
  const hasTime = String(recorded ?? '').trim() !== '';
  // A move to another month carries the text over exactly as it is in the cell.
  const time = !hasTime ? toTimeString(new Date()) : typeof recorded === 'number' ? parseCellTime(recorded) : String(recorded);

  if (parseMonthTab(originalTabName) !== expense.date.slice(0, 7)) {
    // One request for the append and the delete: never a duplicate or a lost row.
    await appendToMonth(spreadsheetId, { ...expense, time }, await deleteRowRequests(spreadsheetId, originalTabName, rowNumber));
    return;
  }
  if (!hasTime) await addMissingHeaders(spreadsheetId, await listTabs(spreadsheetId), [originalTabName]);
  // An existing time cell is left out of the range, so it is not touched at all.
  const range = encodeURIComponent(a1(originalTabName, `A${rowNumber}:${hasTime ? 'G' : 'H'}${rowNumber}`));
  const row = [
    expense.date,
    literal(expense.particulars),
    expense.amount,
    literal(expense.mode),
    literal(expense.bankAccount),
    literal(expense.type),
    literal(expense.spentBy),
    ...(hasTime ? [] : [literal(time)]),
  ];
  await googleFetch(`${SHEETS}/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`, { values: [row] }, 'PUT');
}

/** Whether a sheet row still holds the transaction that was shown to the user. */
function isSameRow(row: unknown[], t: Transaction): boolean {
  const spender = String(row[6] ?? '').trim() || UNSPECIFIED;
  return (
    parseCellDate(row[0]) === t.date &&
    parseAmount(row[2]) === t.amount &&
    String(row[1] ?? '') === t.particulars &&
    String(row[3] ?? '') === t.mode &&
    String(row[4] ?? '') === t.bankAccount &&
    parseType(row[TYPE_COLUMN]) === t.type &&
    spender.toLowerCase() === t.spentBy.toLowerCase() &&
    parseCellTime(row[TIME_COLUMN]) === t.time
  );
}

/**
 * Runs a change to a fetched row after checking it is still where it was. Queued
 * with the balance syncs, so none of them reads the sheet halfway through.
 */
function changeRow(original: SheetTransaction, change: (id: string) => Promise<void>): Promise<void> {
  const { tabName, rowNumber } = original;
  const run = syncQueue.then(() =>
    withSpreadsheet(async (id) => {
      // The sheet may have changed since the fetch (hand edit, another device).
      const [rows] = await readRows(id, [tabName], `A${rowNumber}:H${rowNumber}`);
      if (!isSameRow(rows[0] ?? [], original)) {
        throw new Error('Your sheet changed since this list was loaded, so nothing was changed. Close any open form and try again.');
      }
      await change(id);
    }),
  );
  syncQueue = run.catch(() => {});
  return run;
}

// Balances are brought up to date by the next fetchHistory.
export const deleteTransaction = (original: SheetTransaction) =>
  changeRow(original, (id) => deleteExpenseRow(id, original.tabName, original.rowNumber));

export const updateTransaction = (original: SheetTransaction, updated: Transaction) =>
  changeRow(original, (id) => updateExpenseRow(id, original.tabName, original.rowNumber, updated));

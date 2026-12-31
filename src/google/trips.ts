// Trips and their expenses, in two tabs of the user's sheet.
import { SPLIT_TYPES, type Trip, type TripExpense } from '../types';
import { parseCellDate } from '../lib/dates';
import {
  amountCell,
  appendRow,
  batchUpdate,
  dateCell,
  ensureTab,
  parseAmount,
  readRows,
  text,
  withSpreadsheet,
} from './sheets';

const TRIPS_TAB = 'Trips';
const TRIPS_ID = 4;
const TRIP_HEADERS = ['Trip ID', 'Trip Name', 'Members', 'Status', 'Created Date'];
const EXPENSES_TAB = 'Trip Expenses';
const EXPENSES_ID = 5;
const EXPENSE_HEADERS = ['Trip ID', 'Date', 'Description', 'Amount', 'Paid By', 'Split Type', 'Split Details'];

const tripsTab = (id: string) => ensureTab(id, TRIPS_ID, TRIPS_TAB, TRIP_HEADERS);
const expensesTab = (id: string) => ensureTab(id, EXPENSES_ID, EXPENSES_TAB, EXPENSE_HEADERS);

const cell = (value: unknown) => String(value ?? '').trim();

function parseShares(value: unknown): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(cell(value));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).map(([name, share]) => [name, Number(share) || 0]));
  } catch {
    return {};
  }
}

export interface TripData {
  trips: Trip[];
  expenses: TripExpense[];
  /** Expense rows with an unreadable amount */
  skipped: number;
}

export function fetchTrips(): Promise<TripData> {
  return withSpreadsheet(async (id) => {
    await Promise.all([tripsTab(id), expensesTab(id)]);
    const [[tripRows], [expenseRows]] = await Promise.all([
      readRows(id, [TRIPS_TAB], 'A2:E'),
      readRows(id, [EXPENSES_TAB], 'A2:G'),
    ]);

    const trips: Trip[] = tripRows.flatMap((row) => {
      const tripId = cell(row[0]);
      if (!tripId) return [];
      return [
        {
          id: tripId,
          name: cell(row[1]) || 'Untitled trip',
          members: cell(row[2]).split(',').map((m) => m.trim()).filter(Boolean),
          status: cell(row[3]).toLowerCase() === 'settled' ? ('Settled' as const) : ('Active' as const),
          created: parseCellDate(row[4]) ?? '',
        },
      ];
    });

    let skipped = 0;
    const expenses: TripExpense[] = expenseRows.flatMap((row) => {
      const tripId = cell(row[0]);
      if (!tripId) return [];
      const amount = parseAmount(row[3]);
      if (amount === null) {
        skipped++;
        return [];
      }
      return [
        {
          tripId,
          date: parseCellDate(row[1]) ?? '',
          description: cell(row[2]),
          amount,
          paidBy: cell(row[4]),
          splitType: SPLIT_TYPES.find((t) => t.toLowerCase() === cell(row[5]).toLowerCase()) ?? 'Equal',
          shares: parseShares(row[6]),
        },
      ];
    });
    return { trips, expenses, skipped };
  });
}

export function createTrip(trip: Trip): Promise<void> {
  return withSpreadsheet(async (id) => {
    const sheetId = await tripsTab(id);
    const row = [text(trip.id), text(trip.name), text(trip.members.join(', ')), text(trip.status), dateCell(trip.created)];
    await batchUpdate(id, [appendRow(sheetId, row)]);
  });
}

export function addTripExpense(expense: TripExpense): Promise<void> {
  return withSpreadsheet(async (id) => {
    const sheetId = await expensesTab(id);
    const row = [
      text(expense.tripId),
      dateCell(expense.date),
      text(expense.description),
      amountCell(expense.amount),
      text(expense.paidBy),
      text(expense.splitType),
      text(JSON.stringify(expense.shares)),
    ];
    await batchUpdate(id, [appendRow(sheetId, row)]);
  });
}

export function setTripStatus(tripId: string, status: Trip['status']): Promise<void> {
  return withSpreadsheet(async (id) => {
    const sheetId = await tripsTab(id);
    const [rows] = await readRows(id, [TRIPS_TAB], 'A2:A');
    const index = rows.findIndex((row) => cell(row[0]) === tripId);
    if (index < 0) throw new Error('This trip is no longer in your sheet. Refresh and try again.');
    await batchUpdate(id, [
      {
        updateCells: {
          start: { sheetId, rowIndex: index + 1, columnIndex: 3 },
          rows: [{ values: [text(status)] }],
          fields: 'userEnteredValue',
        },
      },
    ]);
  });
}

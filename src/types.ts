export const TRANSACTION_TYPES = ['Expense', 'Deposit', 'Withdraw'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const EXPENSE_MODES = ['PhonePe', 'GPay', 'Cash'] as const;
export const DEPOSIT_MODES = ['Bank Transfer', 'PhonePe', 'GPay', 'Cash'] as const;

/** Rows saved before the Spent By column existed have no person. */
export const UNSPECIFIED = 'Unspecified';
/** A member name from Settings, a name found in an older row, or UNSPECIFIED. */
export type Spender = string;

export type Plan = 'free' | 'pro';

export const AI_PROVIDERS = ['gemini', 'groq', 'openrouter', 'local'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface Settings {
  members: string[];
  plan: Plan;
  /** Which AI service reads typed text; 'local' sends nothing anywhere */
  aiProvider: AiProvider;
  /** API keys; kept on this device */
  geminiApiKey: string;
  groqApiKey: string;
  openrouterApiKey: string;
  /** Whether the Gemini key is also stored in the sheet, for use on other devices */
  syncKey: boolean;
}

export const TRIP_STATUSES = ['Active', 'Settled'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];
export const SPLIT_TYPES = ['Equal', 'Exact'] as const;
export type SplitType = (typeof SPLIT_TYPES)[number];

export interface Trip {
  id: string;
  name: string;
  members: string[];
  status: TripStatus;
  /** YYYY-MM-DD */
  created: string;
}

export interface TripExpense {
  tripId: string;
  date: string;
  description: string;
  amount: number;
  paidBy: string;
  splitType: SplitType;
  /** Share per member. For Equal splits only the names matter. */
  shares: Record<string, number>;
}

export interface UserProfile {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export interface BankAccount {
  bankName: string;
  last4: string;
  label: string;
  /** Balance before the first tracked month */
  openingBalance: number;
}

export interface Transaction {
  type: TransactionType;
  /** Local calendar date, YYYY-MM-DD */
  date: string;
  particulars: string;
  amount: number;
  /** Empty for withdrawals */
  mode: string;
  bankAccount: string;
  spentBy: Spender;
  /** Local time of saving, HH:mm:ss.SSS (older rows: HH:mm:ss or empty); set when the row is first written */
  time?: string;
}

/** A transaction read from the sheet, with where its row is. */
export interface SheetTransaction extends Transaction {
  tabName: string;
  /** 1-based sheet row; rows below move up when one is deleted, so re-fetch after a delete */
  rowNumber: number;
  /** Empty for rows saved before times were recorded */
  time: string;
}

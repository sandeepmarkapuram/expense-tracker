export const TRANSACTION_TYPES = ['Expense', 'Deposit', 'Withdraw'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const EXPENSE_MODES = ['PhonePe', 'GPay', 'Cash'] as const;
export const DEPOSIT_MODES = ['Bank Transfer', 'PhonePe', 'GPay', 'Cash'] as const;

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
}

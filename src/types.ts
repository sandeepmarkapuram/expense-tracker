export const PAYMENT_MODES = ['PhonePe', 'GPay', 'Cash'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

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
}

export interface Expense {
  /** Local calendar date, YYYY-MM-DD */
  date: string;
  particulars: string;
  amount: number;
  mode: string;
  bankAccount: string;
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const plain = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatINR = (amount: number) => rupees.format(amount);
export const formatNumber = (amount: number) => plain.format(amount);

/** Sums in paise to avoid floating point drift. */
export const sumAmounts = (items: { amount: number }[]) =>
  items.reduce((total, item) => total + Math.round(item.amount * 100), 0) / 100;

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

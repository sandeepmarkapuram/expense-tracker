import type { Spender, Transaction, TransactionType } from '../types';
import type { AccountActivity, AccountSummary } from './balances';
import { formatDate, type DateRange } from './dates';
import { formatNumber, sumAmounts, type summarize, type summarizeByPerson } from './format';

export interface Report {
  title: string;
  range: DateRange;
  userName: string;
  typeFilter: TransactionType | 'All';
  personFilter: Spender | 'All';
  /** Per person, from `transactions` */
  people: ReturnType<typeof summarizeByPerson>;
  /** Rows for the table, already narrowed by typeFilter and personFilter, in the order to print. */
  transactions: Transaction[];
  /** Totals of `transactions`. */
  summary: ReturnType<typeof summarize>;
  /** Per account, for the whole period */
  balances: AccountSummary[];
  /** Per account, from `transactions`; printed instead of `balances` when a type or person filter is on */
  activity?: AccountActivity[];
}

const TYPE_COLORS: Record<TransactionType, [number, number, number]> = {
  Expense: [190, 18, 60],
  Deposit: [4, 120, 87],
  Withdraw: [180, 83, 9],
};

export const reportFileName = ({ range, typeFilter, personFilter }: Report) =>
  `${typeFilter === 'All' ? 'transactions' : typeFilter.toLowerCase()}${personFilter === 'All' ? '' : `_${personFilter.toLowerCase()}`}_${range.start}_to_${range.end}.pdf`;

/** The PDF libraries are loaded only when first needed. */
export async function buildReport(report: Report) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF();
  const { summary, typeFilter, personFilter, transactions } = report;

  // The built-in PDF fonts have no ₹ glyph, so amounts are labelled "Rs.".
  doc.setFontSize(16);
  doc.text(`Transaction Report - ${report.title}`, 14, 18);
  doc.setFontSize(10);
  doc.text(`${report.userName}`, 14, 26);
  doc.text(`${formatDate(report.range.start)} to ${formatDate(report.range.end)}`, 14, 32);

  autoTable(doc, {
    startY: 37,
    head: [['Total Expenses', 'Total Deposits', 'Total Withdrawals', 'Net Flow (Deposits - Expenses)']],
    body: [
      [summary.expenses, summary.deposits, summary.withdrawals, summary.netFlow].map((v) => `Rs. ${formatNumber(v)}`),
    ],
    theme: 'grid',
    styles: { fontSize: 9, halign: 'center' },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85] },
    bodyStyles: { fontStyle: 'bold' },
  });

  const tableBottom = () => (doc as typeof doc & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  doc.text('Account-Wise Summary', 14, tableBottom() + 8);
  const adjusted = report.balances.some((b) => b.adjustment !== 0);
  const accountStyles = {
    styles: { fontSize: 8, halign: 'right', overflow: 'linebreak' },
    headStyles: { fillColor: [51, 65, 85] as [number, number, number] },
    columnStyles: { 0: { halign: 'left' } },
  } as const;
  if (report.activity) {
    autoTable(doc, {
      startY: tableBottom() + 11,
      head: [['Account', 'Deposits (Rs.)', 'Expenses (Rs.)', 'Withdrawals (Rs.)']],
      body: report.activity.map((a) => [
        a.account.replaceAll('•', '*'),
        ...[a.deposits, a.expenses, a.withdrawals].map(formatNumber),
      ]),
      ...accountStyles,
    });
  } else autoTable(doc, {
    startY: tableBottom() + 11,
    head: [
      ['Account', 'Opening (Rs.)', 'Deposits (+)', 'Expenses (-)', 'Withdrawals (-)', ...(adjusted ? ['Adjustment'] : []), 'Closing (Rs.)'],
    ],
    body: report.balances.map((b) => [
      b.account.replaceAll('•', '*'),
      ...[b.opening, b.deposits, b.expenses, b.withdrawals, ...(adjusted ? [b.adjustment] : []), b.closing].map(formatNumber),
    ]),
    ...accountStyles,
  });

  doc.text('Person-Wise Summary', 14, tableBottom() + 8);
  autoTable(doc, {
    startY: tableBottom() + 11,
    head: [['Person', 'Expenses', 'Deposits', 'Withdrawals']],
    body: report.people.map((p) => [
      p.person,
      ...[p.expenses, p.deposits, p.withdrawals].map((v) => `Rs. ${formatNumber(v)}`),
    ]),
    styles: { fontSize: 8, halign: 'right' },
    headStyles: { fillColor: [51, 65, 85] },
    columnStyles: { 0: { halign: 'left' } },
  });

  const summaryBottom = tableBottom();
  const count = `${transactions.length} ${transactions.length === 1 ? 'entry' : 'entries'}`;
  doc.text(`Type: ${typeFilter}  |  Spent By: ${personFilter}  (${count})`, 14, summaryBottom + 8);

  // A total across mixed types means nothing, so only a single-type table gets one.
  const total = formatNumber(sumAmounts(transactions));

  autoTable(doc, {
    startY: summaryBottom + 12,
    head: [['Date', 'Particulars', 'Type', 'Spent By', 'Mode', 'Bank Account', 'Amount (Rs.)']],
    body: transactions.map((t) => [
      formatDate(t.date),
      t.particulars,
      t.type,
      t.spentBy,
      t.mode,
      t.bankAccount.replaceAll('•', '*'),
      formatNumber(t.amount),
    ]),
    foot: typeFilter === 'All' ? undefined : [['', 'Total', '', '', '', '', total]],
    showFoot: 'lastPage',
    styles: { fontSize: 9, overflow: 'linebreak' },
    headStyles: { fillColor: [51, 65, 85] },
    footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42] },
    columnStyles: { 0: { cellWidth: 24 }, 6: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.column.index === 6) data.cell.styles.halign = 'right';
      if (data.section === 'body' && (data.column.index === 2 || data.column.index === 6)) {
        data.cell.styles.textColor = TYPE_COLORS[transactions[data.row.index].type];
      }
    },
  });

  return doc;
}

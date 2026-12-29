import type { Expense } from '../types';
import { formatDate, type DateRange } from './dates';
import { formatNumber, sumAmounts } from './format';

export interface Report {
  title: string;
  range: DateRange;
  userName: string;
  expenses: Expense[];
}

export const reportFileName = ({ range }: Report) => `expenses_${range.start}_to_${range.end}.pdf`;

/** The PDF libraries are loaded only when first needed. */
export async function buildReport(report: Report) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF();
  const total = formatNumber(sumAmounts(report.expenses));

  // The built-in PDF fonts have no ₹ glyph, so amounts are labelled "Rs.".
  doc.setFontSize(16);
  doc.text(`Expense Report - ${report.title}`, 14, 18);
  doc.setFontSize(10);
  doc.text(`${report.userName}`, 14, 26);
  doc.text(`${formatDate(report.range.start)} to ${formatDate(report.range.end)}`, 14, 32);
  doc.text(`Total spent: Rs. ${total}  (${report.expenses.length} expenses)`, 14, 38);

  autoTable(doc, {
    startY: 44,
    head: [['Date', 'Particulars', 'Mode', 'Bank Account', 'Amount (Rs.)']],
    body: [...report.expenses]
      .reverse()
      .map((e) => [
        formatDate(e.date),
        e.particulars,
        e.mode,
        e.bankAccount.replaceAll('•', '*'),
        formatNumber(e.amount),
      ]),
    foot: [['', 'Total', '', '', total]],
    showFoot: 'lastPage',
    styles: { fontSize: 9, overflow: 'linebreak' },
    headStyles: { fillColor: [4, 120, 87] },
    footStyles: { fillColor: [236, 253, 245], textColor: [6, 78, 59] },
    columnStyles: { 0: { cellWidth: 26 }, 4: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.column.index === 4) data.cell.styles.halign = 'right';
    },
  });

  return doc;
}

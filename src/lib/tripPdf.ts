import type { Trip, TripExpense } from '../types';
import type { SplitResult } from '../utils/splitCalculator';
import { formatDate } from './dates';
import { formatNumber } from './format';

export const tripFileName = (trip: Trip) =>
  `trip_${trip.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || trip.id}.pdf`;

/** The PDF libraries are loaded only when first needed. */
export async function buildTripReport(trip: Trip, expenses: TripExpense[], split: SplitResult) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF();
  const bottom = () => (doc as typeof doc & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const headStyles = { fillColor: [51, 65, 85] as [number, number, number] };

  doc.setFontSize(16);
  doc.text(`Trip Report - ${trip.name}`, 14, 18);
  doc.setFontSize(10);
  doc.text(`${trip.members.join(', ')}  |  ${trip.status}`, 14, 26, { maxWidth: 180 });
  doc.text(`Total spent: Rs. ${formatNumber(split.total)}`, 14, 36);

  autoTable(doc, {
    startY: 41,
    head: [['Date', 'Description', 'Paid By', 'Split', 'Amount (Rs.)']],
    body: expenses.map((e) => [
      e.date ? formatDate(e.date) : '',
      split.invalid.includes(e) ? `${e.description} (not counted)` : e.description,
      e.paidBy,
      `${e.splitType}: ${Object.keys(e.shares).join(', ')}`,
      formatNumber(e.amount),
    ]),
    styles: { fontSize: 9, overflow: 'linebreak' },
    headStyles,
    columnStyles: { 0: { cellWidth: 24 }, 4: { halign: 'right' } },
  });

  doc.text('Per-Person Totals', 14, bottom() + 8);
  autoTable(doc, {
    startY: bottom() + 11,
    head: [['Person', 'Paid (Rs.)', 'Share (Rs.)', 'Balance (Rs.)']],
    body: split.balances.map((b) => [b.name, ...[b.paid, b.share, b.net].map(formatNumber)]),
    styles: { fontSize: 9, halign: 'right' },
    headStyles,
    columnStyles: { 0: { halign: 'left' } },
  });

  doc.text('Who Owes Whom', 14, bottom() + 8);
  autoTable(doc, {
    startY: bottom() + 11,
    head: [['From', 'To', 'Amount (Rs.)']],
    body: split.transfers.length
      ? split.transfers.map((t) => [t.from, t.to, formatNumber(t.amount)])
      : [['Everyone is settled up', '', '']],
    styles: { fontSize: 10 },
    headStyles,
    columnStyles: { 2: { halign: 'right' } },
  });

  return doc;
}

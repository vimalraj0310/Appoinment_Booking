// PDF export of a report table (runs in the browser, no server round trip).
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Money for PDFs. jsPDF's built-in fonts have no "₹" glyph, so the currency
 * code is written out: "INR 1,200".
 */
export function pdfMoney(amount, currency = 'INR') {
  const n = Number(amount ?? 0);
  const text = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n);
  return `${currency} ${text}`;
}

/** The built-in fonts only cover Latin-1; replace what they cannot draw. */
const safe = (value) =>
  value === null || value === undefined
    ? ''
    : String(value)
        .replace(/₹/g, 'INR ')
        .replace(/[–—]/g, '-')
        .replace(/…/g, '...')
        .replace(/[^\x00-\xFF]/g, '?');

/**
 * @param {object} p
 * @param {string} p.title
 * @param {string} [p.subtitle]                e.g. the date range
 * @param {{key:string,label:string,align?:'left'|'right'|'center'}[]} p.columns
 * @param {object[]} p.rows
 * @param {string} p.filename
 * @param {[string, string|number][]} [p.summary]
 */
export function exportTablePdf({ title, subtitle, columns, rows, filename, summary = [] }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = margin + 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(safe(title), margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  if (subtitle) {
    y += 16;
    doc.text(safe(subtitle), margin, y);
  }

  if (summary.length) {
    y += 20;
    doc.setFontSize(9);
    // summary items flow left to right and wrap
    let x = margin;
    for (const [label, value] of summary) {
      const text = `${safe(label)}: ${safe(value)}`;
      const width = doc.getTextWidth(text) + 18;
      if (x + width > pageWidth - margin) {
        x = margin;
        y += 13;
      }
      doc.setTextColor(100, 116, 139);
      doc.text(`${safe(label)}: `, x, y);
      doc.setTextColor(15, 23, 42);
      doc.text(safe(value), x + doc.getTextWidth(`${safe(label)}: `), y);
      x += width;
    }
  }

  autoTable(doc, {
    startY: y + 14,
    margin: { left: margin, right: margin, bottom: margin + 10 },
    head: [columns.map((c) => safe(c.label))],
    body: rows.length
      ? rows.map((row) => columns.map((c) => safe(row[c.key])))
      : [[{ content: 'No rows for the selected filters.', colSpan: columns.length, styles: { halign: 'center', textColor: [100, 116, 139] } }]],
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 5, textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.5, overflow: 'linebreak' },
    headStyles: { fillColor: [13, 148, 136], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, { halign: c.align ?? 'left' }])),
    didParseCell: (data) => {
      if (data.section === 'head') data.cell.styles.halign = columns[data.column.index]?.align ?? 'left';
    },
  });

  // footer on every page
  const pages = doc.getNumberOfPages();
  const generated = `Generated ${new Date().toLocaleString('en-IN')}`;
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(safe(generated), margin, pageHeight - 22);
    doc.text(`Page ${i} of ${pages}`, pageWidth - margin, pageHeight - 22, { align: 'right' });
  }

  doc.save(filename);
}

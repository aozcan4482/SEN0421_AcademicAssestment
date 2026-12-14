'use strict';

/**
 * Shared helpers for PDF reports: a document with the bundled DejaVu fonts
 * (Turkish characters), a simple table, date formatting and conversion to a
 * Buffer.
 */
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT = path.resolve(__dirname, '../../assets/fonts/DejaVuSans.ttf');
const FONT_BOLD = path.resolve(__dirname, '../../assets/fonts/DejaVuSans-Bold.ttf');

function createDoc(title) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: title } });
  doc.registerFont('regular', FONT);
  doc.registerFont('bold', FONT_BOLD);
  return doc;
}

const fmtDate = (d) =>
  d ? new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '-';

/** Draws a simple table; moves the cursor below it. */
function table(doc, headers, rows, widths) {
  const x0 = doc.page.margins.left;
  const rowHeight = 18;
  const drawRow = (cells, bold) => {
    if (doc.y + rowHeight > doc.page.height - doc.page.margins.bottom) doc.addPage();
    const y = doc.y;
    let x = x0;
    doc.font(bold ? 'bold' : 'regular').fontSize(9);
    cells.forEach((cell, i) => {
      doc.text(String(cell), x + 3, y + 4, {
        width: widths[i] - 6,
        height: rowHeight - 6, // one line; longer text ends with an ellipsis
        ellipsis: true,
        lineBreak: false,
      });
      x += widths[i];
    });
    doc
      .moveTo(x0, y + rowHeight)
      .lineTo(x0 + widths.reduce((a, b) => a + b, 0), y + rowHeight)
      .strokeColor('#cccccc')
      .lineWidth(0.5)
      .stroke();
    doc.x = x0;
    doc.y = y + rowHeight;
  };
  drawRow(headers, true);
  rows.forEach((r) => drawRow(r, false));
  doc.moveDown(0.8);
}

async function toBuffer(doc) {
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', resolve);
    doc.on('error', reject);
  });
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

module.exports = { createDoc, table, fmtDate, toBuffer };

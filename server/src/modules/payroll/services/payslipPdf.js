// Renders a payslip view (payslipView.js) as a PDF, in memory. Nothing is
// written to disk: payslips are generated on demand from the run.
import PDFDocument from "pdfkit";

const MARGIN = 40;

export const renderPayslipPdf = (view) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: MARGIN, info: { Title: view.title, Author: view.company.name || "HRMS" } });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const width = doc.page.width - MARGIN * 2;
    // The built-in Helvetica has no ₹ glyph: amounts are printed as "Rs.".
    const money = (text) => String(text).replace(/₹/g, "Rs. ");

    doc.font("Helvetica-Bold").fontSize(15).text(view.company.name || (view.simple ? "Salary slip" : "Payslip"), { align: "center" });
    if (view.company.address) doc.font("Helvetica").fontSize(9).fillColor("#444").text(view.company.address, { align: "center" });
    doc.moveDown(0.5).fillColor("#000").font("Helvetica-Bold").fontSize(12).text(view.title, { align: "center" });
    if (!view.final) doc.moveDown(0.3).fillColor("#b00020").fontSize(10).text("NOT FINAL", { align: "center" }).fillColor("#000");
    if (view.note) doc.moveDown(0.3).font("Helvetica").fontSize(9.5).fillColor("#000").text(view.note, { align: "center" });
    doc.moveDown(0.8);

    const pairs = (rows, x, y, colWidth) => {
      let top = y;
      for (const [label, value] of rows) {
        doc.font("Helvetica").fontSize(9).fillColor("#555").text(label, x, top, { width: colWidth * 0.45 });
        doc.font("Helvetica").fontSize(9).fillColor("#000").text(value, x + colWidth * 0.45, top, { width: colWidth * 0.55 });
        top = Math.max(doc.y, top + 13);
      }
      return top;
    };

    const half = width / 2 - 10;
    const top = doc.y;
    const leftEnd = pairs(view.employee, MARGIN, top, half);
    const rightEnd = pairs([...view.days, ["Payment date", view.paymentDate]], MARGIN + half + 20, top, half);
    doc.y = Math.max(leftEnd, rightEnd) + 12;

    const table = (title, rows, totalLabel, total, x, y, colWidth) => {
      doc.rect(x, y, colWidth, 18).fill("#eef1f5").fillColor("#000");
      doc.font("Helvetica-Bold").fontSize(10).text(title, x + 6, y + 5, { width: colWidth - 12 });
      let rowTop = y + 24;
      for (const [label, amount] of rows) {
        doc.font("Helvetica").fontSize(9).text(label, x + 6, rowTop, { width: colWidth * 0.62 });
        const labelEnd = doc.y;
        doc.text(money(amount), x + colWidth * 0.62, rowTop, { width: colWidth * 0.38 - 6, align: "right" });
        rowTop = Math.max(labelEnd, doc.y, rowTop + 13) + 2;
      }
      doc.moveTo(x, rowTop).lineTo(x + colWidth, rowTop).strokeColor("#999").stroke();
      doc.font("Helvetica-Bold").fontSize(9).text(totalLabel, x + 6, rowTop + 5, { width: colWidth * 0.62 });
      doc.text(money(total), x + colWidth * 0.62, rowTop + 5, { width: colWidth * 0.38 - 6, align: "right" });
      return rowTop + 22;
    };

    const tablesTop = doc.y;
    const earnEnd = table("Earnings", view.earnings, "Gross earnings", view.gross, MARGIN, tablesTop, half);
    const dedEnd = table("Deductions", view.deductions, "Total deductions", view.totalDeductions, MARGIN + half + 20, tablesTop, half);
    doc.y = Math.max(earnEnd, dedEnd) + 10;

    doc.rect(MARGIN, doc.y, width, 34).fill("#e8f5e9").fillColor("#000");
    const netTop = doc.y + 6;
    doc.font("Helvetica-Bold").fontSize(12).text(`Net pay: ${money(view.net)}`, MARGIN + 8, netTop, { width: width - 16 });
    doc.font("Helvetica").fontSize(8.5).text(view.netInWords, MARGIN + 8, netTop + 15, { width: width - 16 });
    doc.y = netTop + 40;

    doc.moveDown(1).font("Helvetica-Oblique").fontSize(8).fillColor("#555").text(view.footer, MARGIN, doc.y, { width, align: "center" });
    doc.end();
  });

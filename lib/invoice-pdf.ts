import type { Currency, PayMethod } from "@/lib/subscription";

type Invoice = {
  number: string; payment: string; name: string; email: string; plan: string;
  currency: Currency; method: PayMethod;
  // Paise, cents or pence.
  amount: number; refunded: number;
  paidAt: number; from: number | null; to: number | null; test: boolean;
};

const WIDTH = 595, HEIGHT = 842, LEFT = 56, RIGHT = WIDTH - 56;
const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
// The built-in PDF fonts have no rupee sign.
const signs = { INR: "Rs. ", USD: "$", GBP: "£", EUR: "€" }, methods = { upi: "UPI Autopay", card: "Card", other: "Automatic payment" };
const format = (value: number, currency: Currency) => signs[currency] + new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2 }).format(value / 100);

// Built-in PDF fonts cover Western European letters only. Anything else cannot be printed.
const printable = (text: string) => /^[\x20-\x7e\xa0-\xff]*$/.test(text);
const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, "\"").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
// The euro sign has its own place in the font encoding.
const encode = (text: string) => text.replace(/[\\()]/g, "\\$&").replace(/€/g, "\\200").replace(/[^\x20-\x7e]/g, letter => `\\${letter.charCodeAt(0).toString(8)}`);

// Only amounts are aligned to the right, so only their letters need a width.
const widths = { regular: { R: 722, s: 500 }, bold: { R: 722, s: 556 } };
const amountWidth = (text: string, size: number, bold: boolean) =>
  [...text].reduce((sum, letter) => sum + (/[\d$£€]/.test(letter) ? 556 : letter === "-" ? 333 : widths[bold ? "bold" : "regular"][letter as "R" | "s"] ?? 278), 0) * size / 1000;

function wrap(text: string, length: number) {
  const lines = [""];
  for (const word of text.split(" ").flatMap(item => item.match(new RegExp(`.{1,${length}}`, "g")) ?? [])) {
    const last = lines[lines.length - 1];
    if (last && last.length + word.length >= length) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

// One A4 page, written by hand so the Worker needs no PDF library.
export function invoicePdf(invoice: Invoice) {
  const page: string[] = [], money = (value: number) => format(value, invoice.currency);
  const ink = ".08 .11 .16", muted = ".38 .43 .50";
  const text = (value: string, x: number, y: number, { size = 10.5, bold = false, color = ink } = {}) =>
    page.push(`BT /${bold ? "B" : "R"} ${size} Tf ${color} rg ${x.toFixed(2)} ${HEIGHT - y} Td (${encode(value)}) Tj ET`);
  const amount = (value: string, y: number, { size = 10.5, bold = false } = {}) => text(value, RIGHT - amountWidth(value, size, bold), y, { size, bold });
  const line = (y: number) => page.push(`.85 .87 .90 RG .75 w ${LEFT} ${HEIGHT - y} m ${RIGHT} ${HEIGHT - y} l S`);

  if (invoice.test) {
    page.push(`1 .95 .84 rg ${LEFT} ${HEIGHT - 52} ${RIGHT - LEFT} 24 re f`);
    text("Test payment. No real money was charged.", LEFT + 10, 44, { size: 9.5, color: ".50 .31 .04" });
  }
  text("OrbitFlow", LEFT, 92, { size: 19, bold: true });
  text("www.orbitflow.work", LEFT, 110, { color: muted });
  text("Invoice", LEFT, 162, { size: 25, bold: true });

  const name = plain(invoice.name), names = printable(name) ? wrap(name, 36) : [];
  const billed = [...names, ...wrap(printable(invoice.email) ? invoice.email : "", 40)].filter(Boolean);
  text("Billed to", LEFT, 200, { size: 9.5, color: muted });
  billed.forEach((item, index) => text(item, LEFT, 217 + index * 16, { bold: index < names.length }));
  const facts = [["Invoice number", invoice.number], ["Date", day.format(invoice.paidAt)], ["Payment ID", invoice.payment], ["Paid by", methods[invoice.method]]];
  facts.forEach(([label, value], index) => {
    text(label, 312, 200 + index * 20, { size: 9.5, color: muted });
    text(value, 400, 200 + index * 20);
  });

  let y = Math.max(306, 217 + billed.length * 16 + 26);
  text("Description", LEFT, y, { size: 9.5, color: muted });
  text("Amount", RIGHT - 34, y, { size: 9.5, color: muted });
  line(y + 10);
  text(`OrbitFlow ${invoice.plan}, monthly subscription`, LEFT, y += 32, { bold: true });
  amount(money(invoice.amount), y);
  if (invoice.from && invoice.to) text(`${day.format(invoice.from)} to ${day.format(invoice.to)}`, LEFT, y += 17, { color: muted });
  line(y += 18);
  if (invoice.refunded) {
    text("Paid", 312, y += 24, { color: muted });
    amount(money(invoice.amount), y);
    text("Refunded", 312, y += 20, { color: muted });
    amount(`-${money(invoice.refunded)}`, y);
  }
  text(invoice.refunded ? "Total after refund" : "Total paid", 312, y += 28, { size: 13, bold: true });
  amount(money(invoice.amount - invoice.refunded), y, { size: 13, bold: true });

  const content = page.join("\n");
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /Lang (en-IN) >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>`,
    font("Helvetica"), font("Helvetica-Bold"),
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title (OrbitFlow invoice ${encode(invoice.number)}) >>`,
  ];
  // Every character is ASCII here, so a string length is also a byte offset.
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return { name: `OrbitFlow-invoice-${new Date(invoice.paidAt + 330 * 60000).toISOString().slice(0, 10)}.pdf`, file: new TextEncoder().encode(file) };
}

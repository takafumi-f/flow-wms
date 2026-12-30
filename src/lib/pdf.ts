import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import PDFDocument from 'pdfkit';
import type { DeliveryNote, PickingList } from '@/lib/shipping-documents';
import { formatTokyoDateTime } from '@/lib/utils/date';

const FONT_PATH = path.join(process.cwd(), 'assets/fonts/BIZUDPGothic-Regular.ttf');
const MARGIN = 40;
const CELL_PADDING = 5;
const FOOTER_HEIGHT = 20;
const GRAY = '#666666';
const LINE_COLOR = '#999999';

type Doc = PDFKit.PDFDocument;

let font: Promise<Buffer> | undefined;

async function render(title: string, draw: (doc: Doc) => void): Promise<Buffer> {
  font ??= readFile(FONT_PATH);
  const doc = new PDFDocument({
    size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: title }, font: await font as never,
  });
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  draw(doc);
  addPageNumbers(doc, title);
  doc.end();
  return finished;
}

const contentWidth = (doc: Doc) => doc.page.width - MARGIN * 2;
const contentBottom = (doc: Doc) => doc.page.height - MARGIN - FOOTER_HEIGHT;

function addPageNumbers(doc: Doc, title: string): void {
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor(GRAY).text(`${title}　${i + 1} / ${count}`, MARGIN, contentBottom(doc) + 6, {
      width: contentWidth(doc), align: 'right', lineBreak: false,
    });
  }
}

function drawTitle(doc: Doc, title: string): void {
  doc.fontSize(20).fillColor('black').text(title, MARGIN, MARGIN, { width: contentWidth(doc), align: 'center' });
  doc.moveDown(0.8);
}

function drawFields(doc: Doc, fields: [string, string | null][]): void {
  doc.fontSize(10);
  for (const [label, value] of fields) {
    const y = doc.y;
    doc.fillColor(GRAY).text(label, MARGIN, y, { width: 70 });
    doc.fillColor('black').text(value || '-', MARGIN + 75, y, { width: contentWidth(doc) - 75 });
    doc.moveDown(0.3);
  }
}

interface Column<T> {
  header: string;
  width: number; // 表全体を1とした割合
  align?: 'right' | 'center';
  value: (row: T) => string;
}

// ページをまたぐ場合は、次のページにも見出しを付ける
function drawTable<T>(doc: Doc, columns: Column<T>[], rows: T[]): void {
  const drawRow = (cells: string[], isHeader: boolean) => {
    const widths = columns.map((c) => c.width * contentWidth(doc));
    doc.fontSize(9);
    const height = CELL_PADDING * 2 + Math.max(
      ...cells.map((text, i) => doc.heightOfString(text || ' ', { width: widths[i] - CELL_PADDING * 2 })),
    );
    if (!isHeader && doc.y + height > contentBottom(doc)) {
      doc.addPage();
      drawRow(columns.map((c) => c.header), true);
    }
    const y = doc.y;
    let x = MARGIN;
    cells.forEach((text, i) => {
      if (isHeader) doc.rect(x, y, widths[i], height).fill('#eeeeee');
      doc.rect(x, y, widths[i], height).lineWidth(0.5).stroke(LINE_COLOR);
      doc.fillColor('black').text(text, x + CELL_PADDING, y + CELL_PADDING, {
        width: widths[i] - CELL_PADDING * 2, align: columns[i].align ?? 'left',
      });
      x += widths[i];
    });
    doc.x = MARGIN;
    doc.y = y + height;
  };
  drawRow(columns.map((c) => c.header), true);
  for (const row of rows) drawRow(columns.map((c) => c.value(row)), false);
}

const formatQuantity = (row: { quantity: number; unit: string }) => (
  `${row.quantity.toLocaleString('ja-JP')} ${row.unit}`
);

export function renderPickingList(list: PickingList, printedAt = new Date()): Promise<Buffer> {
  return render(`ピッキングリスト ${list.orderNumber}`, (doc) => {
    drawTitle(doc, 'ピッキングリスト');
    drawFields(doc, [
      ['出荷番号', list.orderNumber],
      ['出荷先', list.recipient],
      ['出荷期日', list.requiredDate],
      ['優先度', String(list.priority)],
      ['備考', list.note],
      ['印刷日時', formatTokyoDateTime(printedAt)],
    ]);
    doc.moveDown(0.5);
    drawTable(doc, [
      { header: '棚', width: 0.13, value: (r) => r.locationCode ?? '在庫不足' },
      { header: '商品コード', width: 0.15, value: (r) => r.itemCode },
      { header: '商品名', width: 0.25, value: (r) => r.itemName },
      { header: 'ロット', width: 0.14, value: (r) => r.lotNumber ?? '' },
      { header: '期限', width: 0.15, value: (r) => r.expiryDate ?? '' },
      { header: '数量', width: 0.12, align: 'right', value: formatQuantity },
      { header: '確認', width: 0.06, align: 'center', value: () => '□' },
    ], list.rows);
  });
}

export function renderDeliveryNote(note: DeliveryNote): Promise<Buffer> {
  return render(`納品書 ${note.orderNumber}`, (doc) => {
    drawTitle(doc, '納品書');
    const top = doc.y;
    const half = contentWidth(doc) / 2 - 10;
    const block = (x: number, texts: [string | null | false, number][]) => {
      doc.y = top;
      for (const [text, size] of texts) {
        if (text) doc.fontSize(size).fillColor('black').text(text, x, doc.y, { width: half }).moveDown(0.2);
      }
      return doc.y;
    };
    const leftBottom = block(MARGIN, [
      [note.postalCode && `〒${note.postalCode}`, 10],
      [note.address, 10],
      [`${note.recipient ?? ''} 様`, 14],
      [note.tel && `TEL: ${note.tel}`, 10],
    ]);
    const rightBottom = block(MARGIN + half + 20, [
      [`出荷番号: ${note.orderNumber}`, 10],
      [`納品日: ${note.deliveryDate}`, 10],
      [' ', 6],
      [note.sender.company, 12],
      [note.sender.warehouse, 10],
      [note.sender.address, 10],
      [note.sender.tel && `TEL: ${note.sender.tel}`, 10],
    ]);
    doc.y = Math.max(leftBottom, rightBottom) + 12;
    doc.fontSize(10).text('下記のとおり納品いたします。', MARGIN, doc.y, { width: contentWidth(doc) });
    doc.moveDown(0.6);
    drawTable(doc, [
      { header: '商品コード', width: 0.18, value: (r) => r.itemCode },
      { header: '商品名', width: 0.35, value: (r) => r.itemName },
      { header: 'ロット', width: 0.17, value: (r) => r.lotNumber ?? '' },
      { header: '期限', width: 0.15, value: (r) => r.expiryDate ?? '' },
      { header: '数量', width: 0.15, align: 'right', value: formatQuantity },
    ], note.rows);
  });
}

// ブラウザーで開き、保存するときは番号をファイル名にする
export function toPdfResponse(pdf: Buffer, fileName: string): NextResponse {
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

import { z } from 'zod';
import { ItemSchema, ReceivingOrderLineSchema, ReceivingOrderSchema } from '@/lib/schemas';
import { CsvFormatError, decodeCsv, parseCsv } from '@/lib/utils/csv';

export const MAX_IMPORT_ROWS = 2_000;
export const MAX_IMPORT_BYTES = 1024 * 1024;

type Convert = (text: string) => unknown;

export interface ImportColumn {
  field: string;
  header: string;
  hint: string; // 「〜で入力してください」に続く形
  isRequired?: boolean;
  convert?: Convert; // 変換できない値は文字のまま返し、入力チェックでエラーにする
}

export interface ImportError {
  line: number;
  message: string;
}

export interface ImportRow<T> {
  line: number;
  value: T;
}

const toInteger: Convert = (text) => {
  const digits = text.normalize('NFKC').replace(/,/g, '');
  return /^-?\d+$/.test(digits) ? Number(digits) : text;
};

const BOOLEANS: Record<string, boolean> = {
  はい: true, true: true, '1': true, いいえ: false, false: false, '0': false,
};
const toBoolean: Convert = (text) => BOOLEANS[text.normalize('NFKC').toLowerCase()] ?? text;

// Excel で保存すると 2026/6/4 の形になる
const toDateString: Convert = (text) => {
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text.normalize('NFKC'));
  return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : text;
};

const DATE_HINT = '2026-06-24 の形の、実在する日付';

export const ITEM_COLUMNS: ImportColumn[] = [
  { field: 'code', header: '商品コード', hint: '100文字以内', isRequired: true },
  { field: 'name', header: '商品名', hint: '255文字以内', isRequired: true },
  { field: 'nameKana', header: '商品名（カナ）', hint: '255文字以内' },
  { field: 'category', header: 'カテゴリ', hint: '100文字以内' },
  { field: 'unit', header: '単位', hint: '50文字以内' },
  { field: 'barcode', header: 'バーコード', hint: '100文字以内' },
  { field: 'weightG', header: '重量(g)', hint: '1以上の整数', convert: toInteger },
  { field: 'unitPrice', header: '単価(円)', hint: '0以上の整数', convert: toInteger },
  { field: 'reorderPoint', header: '発注点', hint: '0以上の整数', convert: toInteger },
  { field: 'reorderQty', header: '発注数量', hint: '1以上の整数', convert: toInteger },
  { field: 'lotManaged', header: 'ロット管理', hint: '「はい」か「いいえ」', convert: toBoolean },
  { field: 'expiryManaged', header: '期限管理', hint: '「はい」か「いいえ」', convert: toBoolean },
];

export const RECEIVING_COLUMNS: ImportColumn[] = [
  { field: 'orderNumber', header: '入荷番号', hint: '100文字以内', isRequired: true },
  { field: 'supplierCode', header: '仕入先コード', hint: '100文字以内' },
  { field: 'expectedDate', header: '入荷予定日', hint: DATE_HINT, convert: toDateString },
  { field: 'itemCode', header: '商品コード', hint: '100文字以内', isRequired: true },
  { field: 'orderedQty', header: '数量', hint: '1以上の整数', isRequired: true, convert: toInteger },
  { field: 'lotNumber', header: 'ロット番号', hint: '100文字以内' },
  { field: 'expiryDate', header: '賞味期限', hint: DATE_HINT, convert: toDateString },
  { field: 'note', header: '備考', hint: '1,000文字以内' },
];

const ReceivingRowSchema = z.object({
  orderNumber: ReceivingOrderSchema.shape.orderNumber,
  supplierCode: z.string().max(100).optional(),
  expectedDate: ReceivingOrderSchema.shape.expectedDate,
  itemCode: ItemSchema.shape.code,
  orderedQty: ReceivingOrderLineSchema.shape.orderedQty.max(2_147_483_647),
  lotNumber: ReceivingOrderLineSchema.shape.lotNumber,
  expiryDate: ReceivingOrderLineSchema.shape.expiryDate,
  note: ReceivingOrderSchema.shape.note,
});

export type ImportItem = z.infer<typeof ItemSchema>;
type ReceivingRow = z.infer<typeof ReceivingRowSchema>;

export interface ImportReceivingOrder {
  orderNumber: string;
  supplierCode?: string;
  expectedDate?: string | null;
  note?: string | null;
  lines: (Pick<ReceivingRow, 'itemCode' | 'orderedQty' | 'lotNumber' | 'expiryDate'> & { line: number })[];
}

// 列の名前を読み取り、1行ずつ入力チェックする。列の誤りなど、行を読めない場合は CsvFormatError にする
function readRows<T>(
  bytes: Uint8Array,
  columns: ImportColumn[],
  schema: z.ZodType<T>,
): { rows: ImportRow<T>[]; errors: ImportError[] } {
  const [head, ...body] = parseCsv(decodeCsv(bytes));
  if (!head) throw new CsvFormatError('ファイルが空です');

  const headers = head.cells.map((h) => h.trim());
  while (headers.at(-1) === '') headers.pop();
  const unknown = headers.filter((h) => !columns.some((c) => c.header === h));
  if (unknown.length > 0) {
    throw new CsvFormatError(`1行目に、使えない列の名前があります: ${unknown.slice(0, 5).map((h) => h || '（空欄）').join('、')}`);
  }
  if (new Set(headers).size !== headers.length) throw new CsvFormatError('1行目に、同じ名前の列があります');
  const missing = columns.filter((c) => c.isRequired && !headers.includes(c.header));
  if (missing.length > 0) {
    throw new CsvFormatError(`1行目に、必要な列がありません: ${missing.map((c) => c.header).join('、')}`);
  }
  if (body.length === 0) throw new CsvFormatError('2行目からのデータがありません');
  if (body.length > MAX_IMPORT_ROWS) {
    throw new CsvFormatError(`一度に取り込めるのは${MAX_IMPORT_ROWS.toLocaleString('ja-JP')}行までです。ファイルを分けてください`);
  }

  const rows: ImportRow<T>[] = [];
  const errors: ImportError[] = [];
  const usedColumns = headers.map((h) => columns.find((c) => c.header === h)!);
  for (const { line, cells } of body) {
    if (cells.slice(headers.length).some((c) => c.trim() !== '')) {
      errors.push({ line, message: '列の数が1行目より多くなっています' });
      continue;
    }
    const input = Object.fromEntries(
      usedColumns
        .map((column, i) => [column, cells[i]?.trim() ?? ''] as const)
        .filter(([, text]) => text !== '')
        .map(([column, text]) => [column.field, column.convert?.(text) ?? text]),
    );
    // 桁の多い数字を Excel で保存すると、4.90123E+12 のように後ろの桁が失われる
    const broken = usedColumns.filter((_, i) => /^\d(\.\d+)?E\+\d+$/i.test(cells[i]?.trim() ?? ''));
    if (broken.length > 0) {
      errors.push(...broken.map(({ header }) => ({
        line, message: `「${header}」の桁が省略されています。Excelの表示形式を「文字列」にして保存し直してください`,
      })));
      continue;
    }
    const parsed = schema.safeParse(input);
    if (parsed.success) {
      rows.push({ line, value: parsed.data });
      continue;
    }
    const wrongFields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    for (const column of columns.filter((c) => wrongFields.has(c.field))) {
      errors.push({
        line,
        message: column.field in input
          ? `「${column.header}」は${column.hint}で入力してください`
          : `「${column.header}」を入力してください`,
      });
    }
  }
  return { rows, errors };
}

export function parseItemCsv(bytes: Uint8Array) {
  const { rows, errors } = readRows(bytes, ITEM_COLUMNS, ItemSchema);
  const firstLines = new Map<string, number>();
  for (const { line, value: { code } } of rows) {
    const first = firstLines.get(code);
    if (first) errors.push({ line, message: `商品コード「${code}」が${first}行目と重複しています` });
    else firstLines.set(code, line);
  }
  return { items: rows, errors };
}

const ORDER_FIELDS = ['supplierCode', 'expectedDate', 'note'] as const;

// 同じ入荷番号の行を、1つの入荷予定にまとめる
export function parseReceivingCsv(bytes: Uint8Array) {
  const { rows, errors } = readRows(bytes, RECEIVING_COLUMNS, ReceivingRowSchema);
  const orders = new Map<string, ImportReceivingOrder>();
  for (const { line, value } of rows) {
    const { orderNumber, itemCode, orderedQty, lotNumber, expiryDate } = value;
    const order = orders.get(orderNumber) ?? { orderNumber, lines: [] };
    orders.set(orderNumber, order);
    for (const field of ORDER_FIELDS) {
      const text = value[field];
      if (!text) continue;
      if (order[field] && order[field] !== text) {
        const { header } = RECEIVING_COLUMNS.find((c) => c.field === field)!;
        errors.push({ line, message: `入荷番号「${orderNumber}」の「${header}」が、ほかの行と違います` });
      } else {
        order[field] = text;
      }
    }
    order.lines.push({ line, itemCode, orderedQty, lotNumber, expiryDate });
  }
  return { orders: [...orders.values()], errors };
}

import { CsvFormatError, decodeCsv, parseCsv, toCsv } from '@/lib/utils/csv';
import { MAX_IMPORT_ROWS, parseItemCsv, parseReceivingCsv } from '@/lib/utils/csv-import';

const bytes = (text: string) => new TextEncoder().encode(text);
const SHIFT_JIS_SHOHIN = [0x8f, 0xa4, 0x95, 0x69]; // 商品

describe('decodeCsv', () => {
  it('[U-CSV-01] UTF-8（BOMの有無）と Shift_JIS を見分けて読む', () => {
    expect(decodeCsv(bytes('商品'))).toBe('商品');
    expect(decodeCsv(bytes('\uFEFF商品'))).toBe('商品');
    expect(decodeCsv(Uint8Array.from(SHIFT_JIS_SHOHIN))).toBe('商品');
  });

  it('[U-CSV-02] CSVではないファイルと UTF-16 は受け付けない', () => {
    expect(() => decodeCsv(Uint8Array.from([0xff, 0xfe, 0x41, 0x00]))).toThrow(CsvFormatError);
    expect(() => decodeCsv(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x00]))).toThrow(CsvFormatError);
  });
});

describe('parseCsv', () => {
  it('[U-CSV-03] 引用符の中のカンマ・改行・引用符を、値として読む', () => {
    expect(parseCsv('a,"b,c","d\r\ne","f""g"\r\nh,,"",i')).toEqual([
      { line: 1, cells: ['a', 'b,c', 'd\r\ne', 'f"g'] },
      { line: 3, cells: ['h', '', '', 'i'] },
    ]);
  });

  it('[U-CSV-04] 空の行を飛ばしても、行番号はファイルのとおりに数える', () => {
    expect(parseCsv('a\n\n,,\nb\rc\n').map((r) => [r.line, r.cells[0]])).toEqual([[1, 'a'], [4, 'b'], [5, 'c']]);
  });

  it('[U-CSV-05] 閉じていない引用符は、行番号を付けてエラーにする', () => {
    expect(() => parseCsv('a\n"b\nc')).toThrow('2行目');
  });
});

describe('toCsv', () => {
  it('[U-CSV-06] 特殊な文字を囲み、出力した内容を元どおり読める', () => {
    const cells = ['a,b', 'c"d', 'e\nf', ''];
    const csv = toCsv([cells, [1, -2, null]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(decodeCsv(bytes(csv))).map((r) => r.cells)).toEqual([cells, ['1', '-2', '']]);
  });

  it('[U-CSV-07] 計算式として実行される文字を、文字として出力する', () => {
    expect(toCsv([['=1+1', '@x', '-a', 'A-01']])).toBe("\uFEFF'=1+1,'@x,'-a,A-01\r\n");
  });
});

const itemCsv = (...lines: string[]) => bytes(lines.join('\r\n'));
const messagesOf = (errors: { line: number; message: string }[]) => (
  errors.map((e) => `${e.line}: ${e.message}`)
);

describe('parseItemCsv', () => {
  it('[U-CSV-08] 列の順番を変えても読め、省略した列は既定値になる', () => {
    const { items, errors } = parseItemCsv(itemCsv('商品名,商品コード,単価(円),ロット管理', ' ねじ ,ITM-1,"1,200",はい', 'くぎ,ITM-2,,'));
    expect(errors).toEqual([]);
    expect(items).toEqual([
      { line: 2, value: { code: 'ITM-1', name: 'ねじ', unit: '個', unitPrice: 1200, lotManaged: true, expiryManaged: false } },
      { line: 3, value: { code: 'ITM-2', name: 'くぎ', unit: '個', unitPrice: 0, lotManaged: false, expiryManaged: false } },
    ]);
  });

  it('[U-CSV-09] 誤りを、行番号と列の名前を付けてすべて返す', () => {
    const { errors } = parseItemCsv(itemCsv(
      '商品コード,商品名,単価(円),期限管理', 'ITM-1,,-1,いいえ', 'ITM-2,くぎ,1.5,たぶん', 'ITM-3,A,1,はい,余分', 'ITM-4,A', 'ITM-4,B',
    ));
    expect(messagesOf(errors)).toEqual([
      '2: 「商品名」を入力してください',
      '2: 「単価(円)」は0以上の整数で入力してください',
      '3: 「単価(円)」は0以上の整数で入力してください',
      '3: 「期限管理」は「はい」か「いいえ」で入力してください',
      '4: 列の数が1行目より多くなっています',
      '6: 商品コード「ITM-4」が5行目と重複しています',
    ]);
  });

  it('[U-CSV-10] Excelで桁が省略された数字を拒否する', () => {
    const { items, errors } = parseItemCsv(itemCsv('商品コード,商品名,バーコード', 'ITM-1,A,4.90123E+12', '1E5,B,4901234567890'));
    expect(errors).toEqual([{ line: 2, message: expect.stringContaining('「バーコード」の桁が省略') }]);
    expect(items.map((i) => i.value.code)).toEqual(['1E5']);
  });

  it('[U-CSV-11] 列の名前の誤り・重複・不足と、データなし・行の超過を拒否する', () => {
    expect(() => parseItemCsv(itemCsv(''))).toThrow('空です');
    expect(() => parseItemCsv(itemCsv('商品コード,商品名,値段', 'A,B,1'))).toThrow('値段');
    expect(() => parseItemCsv(itemCsv('商品コード,商品名,商品名', 'A,B,C'))).toThrow('同じ名前');
    expect(() => parseItemCsv(itemCsv('商品コード', 'A'))).toThrow('商品名');
    expect(() => parseItemCsv(itemCsv('商品コード,商品名'))).toThrow('データがありません');
    const rows = Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => `I${i},A`);
    expect(parseItemCsv(itemCsv('商品コード,商品名,,', ...rows)).items).toHaveLength(MAX_IMPORT_ROWS);
    expect(() => parseItemCsv(itemCsv('商品コード,商品名', ...rows, 'X,A'))).toThrow('2,000行まで');
  });
});

describe('parseReceivingCsv', () => {
  const HEADER = '入荷番号,仕入先コード,入荷予定日,備考,商品コード,数量,賞味期限';

  it('[U-CSV-12] 同じ入荷番号の行を、離れていても1つの入荷予定にまとめる', () => {
    const { orders, errors } = parseReceivingCsv(itemCsv(
      HEADER, 'R-1,S-1,2026/6/4,急ぎ,ITM-1,10,2027-01-31', 'R-2,,,,ITM-1,1,', 'R-1,,,,ITM-2,5,',
    ));
    expect(errors).toEqual([]);
    expect(orders).toEqual([
      {
        orderNumber: 'R-1', supplierCode: 'S-1', expectedDate: '2026-06-04', note: '急ぎ',
        lines: [
          { line: 2, itemCode: 'ITM-1', orderedQty: 10, expiryDate: '2027-01-31' },
          { line: 4, itemCode: 'ITM-2', orderedQty: 5 },
        ],
      },
      { orderNumber: 'R-2', lines: [{ line: 3, itemCode: 'ITM-1', orderedQty: 1 }] },
    ]);
  });

  it('[U-CSV-13] 同じ入荷番号で、仕入先・予定日・備考が違えばエラーにする', () => {
    const { errors } = parseReceivingCsv(itemCsv(HEADER, 'R-1,S-1,2026-06-04,,A,1,', 'R-1,S-2,2026-06-05,x,A,1,', 'R-1,S-1,,y,A,1,'));
    expect(messagesOf(errors)).toEqual([
      '3: 入荷番号「R-1」の「仕入先コード」が、ほかの行と違います',
      '3: 入荷番号「R-1」の「入荷予定日」が、ほかの行と違います',
      '4: 入荷番号「R-1」の「備考」が、ほかの行と違います',
    ]);
  });

  it('[U-CSV-14] 実在しない日付と、0以下の数量を拒否する', () => {
    const { orders, errors } = parseReceivingCsv(itemCsv(HEADER, 'R-1,,2026/2/30,,A,0,'));
    expect(orders).toEqual([]);
    expect(messagesOf(errors)).toEqual([
      '2: 「入荷予定日」は2026-06-24 の形の、実在する日付で入力してください',
      '2: 「数量」は1以上の整数で入力してください',
    ]);
  });
});

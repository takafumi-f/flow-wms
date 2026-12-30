export interface CsvRow {
  line: number; // ファイルの何行目から始まるか
  cells: string[];
}

export class CsvFormatError extends Error {}

// UTF-8 として正しくなければ、Excel が標準で使う Shift_JIS とみなす
export function decodeCsv(bytes: Uint8Array): string {
  for (const encoding of ['utf-8', 'shift_jis']) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      // 値が0の文字は、UTF-16 のCSVや、CSVではないファイルに含まれる
      if (!text.includes('\0')) return text;
    } catch {
      // この文字コードではない
    }
  }
  throw new CsvFormatError('文字コードを読み取れません。UTF-8 か Shift_JIS のCSVを選んでください');
}

// "" で囲んだ項目の中では、カンマ・改行・""（引用符そのもの）を値として扱う。空の行は飛ばす
export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let isQuoted = false;
  let line = 1;
  let startLine = 1;

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== '')) rows.push({ line: startLine, cells });
    cells = [];
    cell = '';
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (isQuoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        isQuoted = false;
      } else {
        if (char === '\n') line++;
        cell += char;
      }
    } else if (char === '"' && cell === '') {
      isQuoted = true;
    } else if (char === ',') {
      cells.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
      line++;
      startLine = line;
    } else {
      cell += char;
    }
  }
  if (isQuoted) throw new CsvFormatError(`${startLine}行目の「"」が閉じられていません`);
  endRow();
  return rows;
}

// Excel で文字化けしないように BOM を付ける
export function toCsv(rows: (string | number | null)[][]): string {
  return `\uFEFF${rows.map((row) => row.map(toCell).join(',')).join('\r\n')}\r\n`;
}

function toCell(value: string | number | null): string {
  if (typeof value === 'number') return String(value);
  if (!value) return '';
  // = などで始まる文字を、Excel が計算式として実行しないようにする
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
